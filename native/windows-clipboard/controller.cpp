/**
 * 模块职责（中文）：提供本用户/会话的策略配置、状态和受控启动命令。把授权阶段、精确进程创建时间、固定文件摘要和 Job 归属反复核对，只有早期策略已就绪才恢复主线程；失败清理自身持有的孩子。
 * Module responsibilities (English): Provide current-user/session policy configuration/status/controlled launch commands. Revalidate authorization phases, exact process creation time, pinned file digest and Job membership, resume only after early policy readiness and clean owned children on failure.
 */
/** Windows 剪贴板控制器：核实精确进程与文件身份，装载策略并按 prepared、attached、committed 握手控制挂起启动。 */
#ifndef _WIN32_WINNT
#define _WIN32_WINNT 0x0a00
#endif
#include "protocol.h"
#include "early-import.h"
#include "control-system.h"
#include "descendant-reservation.h"
#include "descendant-token.h"
#include <tlhelp32.h>
#include <sddl.h>
#include <wincrypt.h>
#include <xmllite.h>
#include <shlwapi.h>
#include <algorithm>
#include <cstring>
#include <exception>
#include <iostream>
#include <string>
#include <vector>

#ifndef SAKURA_CLIPBOARD_BUILD
#error The native build identity is required
#endif
struct Handle {
  HANDLE value;
  /** 中文：取得传入内核句柄的独占关闭责任，复制被删除以避免重复 CloseHandle。 English: Take exclusive closing responsibility for the supplied kernel handle, with copying deleted to prevent double CloseHandle. 参数声明 / Declared parameters: HANDLE h. */
  explicit Handle(HANDLE h):value(h) {}
  /** 中文：关闭仍有效的自有内核句柄，空值或 INVALID_HANDLE_VALUE 不关闭。 English: Close a still-valid owned kernel handle, skipping null/INVALID_HANDLE_VALUE. */
  ~Handle() { if (value && value!=INVALID_HANDLE_VALUE) CloseHandle(value); }
  /** 中文：删除此类型的复制构造，避免裸句柄或自有缓冲区被多个对象重复释放；传入对象不能通过此声明复制。 English: Delete this type's copy constructor to prevent multiple objects releasing the same raw handle/owned buffer; the supplied object cannot be copied through this declaration. 参数声明 / Declared parameters: const Handle&. */
  Handle(const Handle&)=delete;
};
/** 中文：严格将宽文本编码为 UTF-8，拒绝无效 Unicode，供 JSON 输出和摘要比较使用。 English: Strictly encode wide text as UTF-8, rejecting invalid Unicode for JSON output and digest comparison. 参数声明 / Declared parameters: const std::wstring& value. */
static std::string utf8(const std::wstring& value) {
  const int count=WideCharToMultiByte(CP_UTF8,WC_ERR_INVALID_CHARS,value.data(),int(value.size()),nullptr,0,nullptr,nullptr);
  if (!count && !value.empty()) throw std::runtime_error("invalid Unicode path");
  std::string result(count,'\0');
  if (count) WideCharToMultiByte(CP_UTF8,WC_ERR_INVALID_CHARS,value.data(),int(value.size()),result.data(),count,nullptr,nullptr);
  return result;
}
/** 中文：先转 UTF-8，再转义引号、反斜杠和控制字符，返回完整 JSON 字符串字面量。 English: Encode UTF-8 and escape quotes/backslashes/control bytes, returning a complete JSON string literal. 参数声明 / Declared parameters: const std::wstring& value. */
static std::string json(const std::wstring& value) {
  const auto encoded=utf8(value);
  std::string result="\"";
  for (const unsigned char c:encoded) {
    if (c=='"' || c=='\\') { result+='\\'; result+=char(c); }
    else if (c<32) {
      constexpr char hex[]="0123456789abcdef";
      result+="\\u00"; result+=hex[c>>4]; result+=hex[c&15];
    } else result+=char(c);
  }
  return result+'"';
}
/** 中文：按 Windows 序数且忽略大小写比较完整宽字符串，不依赖当前语言区域。 English: Compare complete wide strings ordinally/case-insensitively without depending on locale. 参数声明 / Declared parameters: const std::wstring& a,const std::wstring& b. */
static bool same(const std::wstring& a,const std::wstring& b) {
  return CompareStringOrdinal(a.data(),int(a.size()),b.data(),int(b.size()),TRUE)==CSTR_EQUAL;
}
/** 中文：读取进程 TokenUser 数据，限制缓冲到 64 KiB，并用 RAII 关闭临时令牌；失败抛错而非返回空 SID。 English: Read process TokenUser data with a sixty-four-KiB bound and RAII token closure; throw on failure rather than returning an empty SID. 参数声明 / Declared parameters: HANDLE process. */
static std::vector<unsigned char> user(HANDLE process) {
  HANDLE tokenRaw=nullptr;
  if (!OpenProcessToken(process,TOKEN_QUERY,&tokenRaw)) throw std::runtime_error("process token unavailable");
  Handle token(tokenRaw); DWORD length=0;
  GetTokenInformation(token.value,TokenUser,nullptr,0,&length);
  if (!length || length>65536) throw std::runtime_error("invalid process token");
  std::vector<unsigned char> bytes(length);
  if (!GetTokenInformation(token.value,TokenUser,bytes.data(),length,&length)) throw std::runtime_error("process token unavailable");
  return bytes;
}
/** 中文：将目标进程与控制器 TokenUser SID 比较，仅同一 Windows 用户可进入后续附加流程。 English: Compare target/controller TokenUser SIDs so only the same Windows user enters attachment checks. 参数声明 / Declared parameters: HANDLE process. */
static bool ownUser(HANDLE process) {
  const auto actual=user(process), expected=user(GetCurrentProcess());
  return EqualSid(reinterpret_cast<const TOKEN_USER*>(actual.data())->User.Sid,
    reinterpret_cast<const TOKEN_USER*>(expected.data())->User.Sid)!=FALSE;
}
/** 中文：从已持有进程句柄读取完整映像路径，失败明确拒绝身份判断。 English: Read the complete image path from a held process handle and explicitly reject failed identity inspection. 参数声明 / Declared parameters: HANDLE process. */
static std::wstring image(HANDLE process) {
  std::wstring result(32768,L'\0'); DWORD length=DWORD(result.size());
  if (!QueryFullProcessImageNameW(process,0,result.data(),&length)) throw std::runtime_error("process image unavailable");
  result.resize(length); return result;
}
/** 中文：仅接受非空十进制数字串，检查转换溢出和尾部字符，返回 uint64 整数。 English: Accept nonempty decimal digits only, check overflow/trailing characters and return a uint64 integer. 参数声明 / Declared parameters: const wchar_t* value. */
static uint64_t number(const wchar_t* value) {
  if (!value || !*value || !std::all_of(value,value+wcslen(value),[](wchar_t c){return c>=L'0' && c<=L'9';}))
    throw std::runtime_error("invalid integer");
  wchar_t* last=nullptr; errno=0;
  const auto result=wcstoull(value,&last,10);
  if (errno || !last || *last) throw std::runtime_error("invalid integer");
  return result;
}
/** 中文：验证 owner 的 36 字符身份形状并组合 owner、PID、创建时间为策略映射名，防止 PID 重用复用旧映射。 English: Validate the owner's thirty-six-character identity shape and combine owner/PID/creation time into a mapping name, preventing PID reuse from selecting old mappings. 参数声明 / Declared parameters: const wchar_t* owner,DWORD pid,uint64_t created. */
static std::wstring mapping(const wchar_t* owner,DWORD pid,uint64_t created) {
  const std::wstring name(owner);
  if (name.size()!=36 || !std::all_of(name.begin(),name.end(),[](wchar_t c){return (c>=L'a'&&c<=L'f') || (c>=L'0'&&c<=L'9') || c==L'-';}))
    throw std::runtime_error("invalid policy owner");
  return L"Local\\SakuraClipboard."+name+L"."+std::to_wstring(pid)+L"."+std::to_wstring(created);
}
/** 中文：用 IsWow64Process2 判断仅支持的 x86/x64 位数，检查不可用或其他架构返回零。 English: Use IsWow64Process2 for supported x86/x64 width, returning zero on unavailable inspection/other architectures. 参数声明 / Declared parameters: HANDLE process. */
static unsigned bits(HANDLE process) {
  USHORT wow=0,native=0;
  /** 中文：声明 IsWow64Process2 动态调用契约，输出进程和宿主机器类型以判断目标位宽。 English: Declare the dynamic IsWow64Process2 contract reporting process/host machine types for target bitness. 参数声明 / Declared parameters: HANDLE,USHORT*,USHORT*. */
  using Inspect=BOOL (WINAPI *)(HANDLE,USHORT*,USHORT*);
  const auto inspect=reinterpret_cast<Inspect>(GetProcAddress(GetModuleHandleW(L"kernel32.dll"),"IsWow64Process2"));
  if (!inspect || !inspect(process,&wow,&native)) return 0;
  if (wow==IMAGE_FILE_MACHINE_I386) return 32;
  return wow==IMAGE_FILE_MACHINE_UNKNOWN && native==IMAGE_FILE_MACHINE_AMD64 ? 64 : 0;
}
/** 中文：枚举精确进程模块，支持完整路径或明确 basename 比较；只对加载表变化的 ERROR_BAD_LENGTH 有界重试，权限/身份错误直接拒绝。 English: Enumerate exact-process modules by full path or explicitly selected basename. Retry only loader-table ERROR_BAD_LENGTH within a bound; reject authority/identity errors immediately. 参数声明 / Declared parameters: DWORD pid,const std::wstring& wanted,bool basename=false. */
static uintptr_t module(DWORD pid,const std::wstring& wanted,bool basename=false) {
  Handle snapshot(nullptr);
  for(unsigned attempt=0;attempt<32;++attempt) {
    snapshot.value=CreateToolhelp32Snapshot(TH32CS_SNAPMODULE|TH32CS_SNAPMODULE32,pid);
    if(snapshot.value!=INVALID_HANDLE_VALUE)break;
    const DWORD error=GetLastError();
    // The documented snapshot API can reject a changing loader table with
    // ERROR_BAD_LENGTH. Retry only that case; identity/permission/architecture
    // failures remain explicit and never authorize attachment.
    if(error!=ERROR_BAD_LENGTH || attempt==31)
      throw std::runtime_error("process modules unavailable (Win32 "+std::to_string(error)+")");
    Sleep(10);
  }
  MODULEENTRY32W entry{}; entry.dwSize=sizeof(entry);
  if (Module32FirstW(snapshot.value,&entry)) do {
    if (same(basename ? entry.szModule : entry.szExePath,wanted)) return reinterpret_cast<uintptr_t>(entry.modBaseAddr);
  } while (Module32NextW(snapshot.value,&entry));
  return 0;
}
/** 中文：为远端函数分配并写入参数，等待线程结束后释放；30 秒未结束时保留目标仍拥有的内存以免初始化读取已释放地址，并报告 pending。 English: Allocate/write remote-call arguments and free them after thread completion. If still running after thirty seconds, retain target-owned memory to avoid initialization use-after-free and report pending. 参数声明 / Declared parameters: HANDLE process,uintptr_t function,const void* contents,size_t length. */
static DWORD remote(HANDLE process,uintptr_t function,const void* contents,size_t length) {
  void* memory=VirtualAllocEx(process,nullptr,length,MEM_COMMIT|MEM_RESERVE,PAGE_READWRITE);
  if (!memory) throw std::runtime_error("remote argument allocation failed");
  SIZE_T written=0;
  if (!WriteProcessMemory(process,memory,contents,length,&written) || written!=length) {
    VirtualFreeEx(process,memory,0,MEM_RELEASE); throw std::runtime_error("remote argument write failed");
  }
  Handle thread(CreateRemoteThread(process,nullptr,0,reinterpret_cast<LPTHREAD_START_ROUTINE>(function),memory,0,nullptr));
  if (!thread.value) {
    VirtualFreeEx(process,memory,0,MEM_RELEASE); throw std::runtime_error("process rejects native attachment");
  }
  const DWORD wait=WaitForSingleObject(thread.value,30000);
  if (wait!=WAIT_OBJECT_0) {
    // The target still owns this argument. Freeing it would race its initializer.
    throw std::runtime_error("native attachment still pending");
  }
  DWORD result=0; const BOOL read=GetExitCodeThread(thread.value,&result);
  VirtualFreeEx(process,memory,0,MEM_RELEASE);
  if (!read) throw std::runtime_error("native attachment result unavailable");
  return result;
}
/** 中文：若精确 DLL 已在目标加载则复用，否则按目标系统加载器模块基址计算 LoadLibraryW 地址并调用；事后必须找到预期完整路径。 English: Reuse an already loaded exact DLL, otherwise derive target LoadLibraryW from its system-loader module base and invoke it; require the expected full path afterward. 参数声明 / Declared parameters: HANDLE process,DWORD pid,const std::wstring& library. */
static void loaded(HANDLE process,DWORD pid,const std::wstring& library) {
  if (library.size()>=MAX_PATH || library.empty()) throw std::runtime_error("native library path too long");
  if (module(pid,library)) return;
  HMODULE owner=nullptr;
  const auto load=GetProcAddress(GetModuleHandleW(L"kernel32.dll"),"LoadLibraryW");
  if (!load || !GetModuleHandleExW(GET_MODULE_HANDLE_EX_FLAG_FROM_ADDRESS|GET_MODULE_HANDLE_EX_FLAG_UNCHANGED_REFCOUNT,
      reinterpret_cast<LPCWSTR>(load),&owner)) throw std::runtime_error("system loader unavailable");
  wchar_t ownerPath[MAX_PATH]{};
  if (!GetModuleFileNameW(owner,ownerPath,MAX_PATH)) throw std::runtime_error("system loader unavailable");
  const std::wstring full(ownerPath);
  const auto base=module(pid,full.substr(full.find_last_of(L"\\/")+1),true);
  if (!base) throw std::runtime_error("target system loader unavailable");
  const auto address=base+(reinterpret_cast<uintptr_t>(load)-reinterpret_cast<uintptr_t>(owner));
  remote(process,address,library.c_str(),(library.size()+1)*sizeof(wchar_t));
  if (!module(pid,library)) throw std::runtime_error("native library did not load");
}
/** 中文：只映射 DLL 元数据取得配置导出偏移，不执行本地初始化；构造固定 ABI 请求后调用目标模块配置入口。 English: Map DLL metadata without local initialization to obtain the configuration-export offset, then call the target entry with the fixed-ABI request. 参数声明 / Declared parameters: HANDLE process,DWORD pid,const std::wstring& library,const std::wstring& name. */
static DWORD configure(HANDLE process,DWORD pid,const std::wstring& library,const std::wstring& name) {
  HMODULE local=LoadLibraryExW(library.c_str(),nullptr,DONT_RESOLVE_DLL_REFERENCES|LOAD_LIBRARY_SEARCH_DLL_LOAD_DIR);
  if (!local) throw std::runtime_error("native library metadata unavailable");
  const auto symbol=GetProcAddress(local,"SakuraConfigureClipboard");
  const auto offset=reinterpret_cast<uintptr_t>(symbol)-reinterpret_cast<uintptr_t>(local);
  FreeLibrary(local);
  if (!symbol) throw std::runtime_error("native library entry missing");
  SakuraClipboardConfigure request{SakuraClipboardMagic,SakuraClipboardVersion,{}};
  if (name.size()>=192) throw std::runtime_error("policy section name too long");
  std::copy(name.begin(),name.end(),request.section);
  return remote(process,module(pid,library)+offset,&request,sizeof(request));
}
/** 中文：列举同会话、同用户且身份可读的进程，输出 PID、创建时间、映像和位数；无法核实的条目跳过。 English: List inspectable same-session/same-user processes with PID/creation/image/width, skipping unverifiable entries. */
static void list() {
  Handle snapshot(CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS,0));
  if (snapshot.value==INVALID_HANDLE_VALUE) throw std::runtime_error("process list unavailable");
  PROCESSENTRY32W entry{}; entry.dwSize=sizeof(entry);
  DWORD ownSession=0; ProcessIdToSessionId(GetCurrentProcessId(),&ownSession);
  bool first=true; std::cout<<"{\"processes\":[";
  if (Process32FirstW(snapshot.value,&entry)) do {
    if (entry.th32ProcessID==GetCurrentProcessId()) continue;
    DWORD sessionId=0;
    if (!ProcessIdToSessionId(entry.th32ProcessID,&sessionId) || sessionId!=ownSession) continue;
    Handle process(OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION,FALSE,entry.th32ProcessID));
    if (!process.value) continue;
    try {
      if (!ownUser(process.value)) continue;
      const auto name=image(process.value);
      const auto created=processCreation(process.value);
      if (!created) continue;
      if (!first) std::cout<<',';
      first=false;
      std::cout<<"{\"pid\":"<<entry.th32ProcessID<<",\"created\":\""<<created<<"\",\"image\":"<<json(name)<<",\"bits\":"<<bits(process.value)<<'}';
    } catch (...) {}
  } while (Process32NextW(snapshot.value,&entry));
  std::cout<<"]}"<<std::endl;
}
/** 中文：读取创建预留与策略映射，用偶数 sequence 前后核对稳定快照，校验 magic/version/进程身份后输出就绪、兼容和阻止计数。 English: Read creation reservations/policy mapping, bracket stable snapshots with equal even sequences and validate magic/version/process identity before reporting readiness/compatibility/block counts. 参数声明 / Declared parameters: const wchar_t* owner,DWORD pid,uint64_t created,bool newline=true. */
static void state(const wchar_t* owner,DWORD pid,uint64_t created,bool newline=true) {
  const bool reserved=descendantCreationPending(owner,pid,created);
  const auto name=mapping(owner,pid,created);
  Handle object(OpenFileMappingW(FILE_MAP_READ,FALSE,name.c_str()));
  if (!object.value) {
    // Only an absent mapping confirms that there is no policy to disable.
    const DWORD error=GetLastError();
    if (error!=ERROR_FILE_NOT_FOUND)
      throw std::runtime_error("policy status unavailable (Win32 "+std::to_string(error)+")");
    std::cout<<"{\"present\":false,\"reserved\":"<<(reserved?"true":"false")<<'}'<<(newline?"\n":"");
    return;
  }
  const auto data=static_cast<const SakuraClipboardPolicy*>(MapViewOfFile(object.value,FILE_MAP_READ,0,0,sizeof(SakuraClipboardPolicy)));
  if (!data) throw std::runtime_error("policy section unavailable");
  SakuraClipboardPolicy value{};
  bool stable=false;
  for (int attempt=0;attempt<32;++attempt) {
    const LONG before=data->sequence;
    if (before & 1) continue;
    MemoryBarrier(); std::memcpy(&value,data,sizeof(value)); MemoryBarrier();
    if (before==data->sequence) { stable=true; break; }
  }
  if (!stable) { UnmapViewOfFile(data); throw std::runtime_error("native policy update still pending"); }
  if (value.magic!=SakuraClipboardMagic || value.version!=SakuraClipboardVersion || value.pid!=pid || value.creationTime!=created) {
    UnmapViewOfFile(data); throw std::runtime_error("existing native policy version differs");
  }
  std::cout<<"{\"present\":true,\"ready\":"<<(value.status==1 ? "true":"false")<<",\"active\":"<<(value.active ? "true":"false")
    <<",\"compatible\":"<<(std::memcmp(value.build,SAKURA_CLIPBOARD_BUILD,65)==0?"true":"false")
    <<",\"flags\":"<<value.flags<<",\"maximum\":"<<value.maxTextBytes<<",\"blockedCopy\":"<<value.blockedCopy<<",\"blockedPaste\":"<<value.blockedPaste
    <<",\"reserved\":"<<(reserved?"true":"false")<<'}'<<(newline?"\n":"");
  UnmapViewOfFile(data);
}
/** 中文：反复核对同用户同会话及精确 PID/创建时间/映像，拒绝仍在受控创建中的子进程；持 writer 锁按奇偶 sequence 原子发布规则，复用已就绪同构建 DLL，失败释放映射和锁。 English: Verify same user/session and exact PID/creation/image, refusing children still in controlled creation. Publish rules under writer lock/odd-even sequence, reuse ready same-build DLLs and release mapping/lock on failure. 参数声明 / Declared parameters: const wchar_t* owner,DWORD pid,uint64_t created,const std::wstring& expected,const std::wstring& library,uint32_t flags,uint32_t maximum,bool active,bool report=true. */
static void apply(const wchar_t* owner,DWORD pid,uint64_t created,const std::wstring& expected,const std::wstring& library,uint32_t flags,uint32_t maximum,bool active,bool report=true) {
  if (flags>15 || maximum<1024 || maximum>1048576) throw std::runtime_error("invalid clipboard rule");
  Handle process(OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION|PROCESS_CREATE_THREAD|PROCESS_VM_OPERATION|PROCESS_VM_WRITE|PROCESS_VM_READ|SYNCHRONIZE,FALSE,pid));
  if (!process.value) throw std::runtime_error("process rejects native attachment");
  DWORD targetSession=0, ownSession=0;
  if (!ProcessIdToSessionId(pid,&targetSession) || !ProcessIdToSessionId(GetCurrentProcessId(),&ownSession) ||
      targetSession!=ownSession || !ownUser(process.value) || processCreation(process.value)!=created || !same(image(process.value),expected))
    throw std::runtime_error("process identity changed");
  const auto architecture=bits(process.value);
  if (architecture!=32 && architecture!=64) throw std::runtime_error("native process architecture unsupported");
  const auto name=mapping(owner,pid,created);
  if(descendantCreationPending(owner,pid,created))throw std::runtime_error("controlled child creation is pending; ordinary attachment refused");
  const auto token=user(GetCurrentProcess()); wchar_t* sid=nullptr;
  if (!ConvertSidToStringSidW(reinterpret_cast<const TOKEN_USER*>(token.data())->User.Sid,&sid)) throw std::runtime_error("policy ACL unavailable");
  const std::wstring descriptor=L"D:P(A;;GA;;;"+std::wstring(sid)+L")(A;;GA;;;SY)";
  LocalFree(sid);
  PSECURITY_DESCRIPTOR security=nullptr;
  if (!ConvertStringSecurityDescriptorToSecurityDescriptorW(descriptor.c_str(),SDDL_REVISION_1,&security,nullptr)) throw std::runtime_error("policy ACL unavailable");
  SECURITY_ATTRIBUTES attributes{sizeof(attributes),security,FALSE};
  Handle object(CreateFileMappingW(INVALID_HANDLE_VALUE,&attributes,PAGE_READWRITE,0,sizeof(SakuraClipboardPolicy),name.c_str()));
  const bool exists=GetLastError()==ERROR_ALREADY_EXISTS;
  Handle writer(CreateMutexW(&attributes,FALSE,(name+L".writer").c_str()));
  LocalFree(security);
  if (!object.value || !writer.value) throw std::runtime_error("policy section unavailable");
  const DWORD acquired=WaitForSingleObject(writer.value,30000);
  if (acquired!=WAIT_OBJECT_0 && acquired!=WAIT_ABANDONED) throw std::runtime_error("native policy writer still pending");
  auto data=static_cast<SakuraClipboardPolicy*>(MapViewOfFile(object.value,FILE_MAP_ALL_ACCESS,0,0,sizeof(SakuraClipboardPolicy)));
  if (!data) { ReleaseMutex(writer.value); throw std::runtime_error("policy section unavailable"); }
  try {
    if (!exists) {
      std::memset(data,0,sizeof(*data));
      data->magic=SakuraClipboardMagic; data->version=SakuraClipboardVersion; data->pid=pid; data->creationTime=created;
      std::memcpy(data->build,SAKURA_CLIPBOARD_BUILD,65);
    } else if (data->magic!=SakuraClipboardMagic || data->version!=SakuraClipboardVersion || data->pid!=pid ||
        data->creationTime!=created || (active && std::memcmp(data->build,SAKURA_CLIPBOARD_BUILD,65)!=0))
      throw std::runtime_error("existing native policy version differs");
    const LONG revision=InterlockedCompareExchange(&data->sequence,0,0);
    InterlockedExchange(&data->sequence,revision|1);
    data->active=active; data->flags=flags; data->maxTextBytes=maximum;
    MemoryBarrier(); InterlockedExchange(&data->sequence,LONG(uint32_t(revision|1)+1u));
    // The process's DLL owns a ready mapping. Reuse it when the same build is
    // installed at a new path after an update; loading a second copy would
    // stack duplicate detours and OLE wrappers in an otherwise current process.
    if ((active || !exists) && data->status!=1) {
      if (architecture!=sizeof(void*)*8) throw std::runtime_error("native attachment requires a matching architecture controller");
      loaded(process.value,pid,library);
      const DWORD answer=configure(process.value,pid,library,name);
      if (answer || data->status!=1) throw std::runtime_error("native clipboard API attachment failed");
    }
  } catch (...) { UnmapViewOfFile(data); ReleaseMutex(writer.value); throw; }
  UnmapViewOfFile(data); ReleaseMutex(writer.value);
  if (report) { state(owner,pid,created); std::cout.flush(); }
}
/** 中文：从精确文件句柄重置偏移并流式计算 SHA-256，限制有效文件至 512 MiB，始终释放加密上下文，失败不返回部分摘要。 English: Reset the held file offset and stream SHA-256 for valid files up to 512 MiB, always releasing crypto contexts and never returning partial digests on failure. 参数声明 / Declared parameters: HANDLE file. */
static std::string fileDigest(HANDLE file) {
  LARGE_INTEGER size{}, start{};
  if (!GetFileSizeEx(file,&size) || size.QuadPart<=0 || size.QuadPart>512ll*1024*1024 ||
      !SetFilePointerEx(file,start,nullptr,FILE_BEGIN)) throw std::runtime_error("invalid application file");
  HCRYPTPROV provider=0; HCRYPTHASH hash=0;
  if (!CryptAcquireContextW(&provider,nullptr,nullptr,PROV_RSA_AES,CRYPT_VERIFYCONTEXT))
    throw std::runtime_error("application digest unavailable");
  if (!CryptCreateHash(provider,CALG_SHA_256,0,0,&hash)) {
    CryptReleaseContext(provider,0); throw std::runtime_error("application digest unavailable");
  }
  unsigned char buffer[65536], digest[32]; DWORD count=0,length=32;
  bool good=true;
  do {
    if (!ReadFile(file,buffer,sizeof(buffer),&count,nullptr) || (count && !CryptHashData(hash,buffer,count,0))) {good=false;break;}
  } while (count);
  good=good && CryptGetHashParam(hash,HP_HASHVAL,digest,&length,0) && length==32;
  CryptDestroyHash(hash); CryptReleaseContext(provider,0);
  if (!good) throw std::runtime_error("application digest unavailable");
  std::string value;
  constexpr char hex[]="0123456789abcdef";
  for (const unsigned char byte:digest) {value+=hex[byte>>4];value+=hex[byte&15];}
  return value;
}
/** 中文：核对普通非重解析文件、规范最终路径和完整 SHA-256，确保被固定文件仍是预选映像，而非同名替代。 English: Verify a regular nonreparse file, normalized final path and full SHA-256 so the pinned file remains the selected image rather than a same-name replacement. 参数声明 / Declared parameters: HANDLE file,const std::wstring& expected,const std::wstring& wantedDigest. */
static void selectedFile(HANDLE file,const std::wstring& expected,const std::wstring& wantedDigest) {
  if (wantedDigest.size()!=64 || !std::all_of(wantedDigest.begin(),wantedDigest.end(),[](wchar_t c){
      return (c>=L'0'&&c<=L'9') || (c>=L'a'&&c<=L'f');})) throw std::runtime_error("invalid application digest");
  FILE_ATTRIBUTE_TAG_INFO information{};
  if (!GetFileInformationByHandleEx(file,FileAttributeTagInfo,&information,sizeof(information)) ||
      (information.FileAttributes & (FILE_ATTRIBUTE_DIRECTORY|FILE_ATTRIBUTE_REPARSE_POINT)))
    throw std::runtime_error("application must be a regular file");
  std::wstring actual(32768,L'\0');
  const DWORD size=GetFinalPathNameByHandleW(file,actual.data(),DWORD(actual.size()),FILE_NAME_NORMALIZED|VOLUME_NAME_DOS);
  if (!size || size>=actual.size()) throw std::runtime_error("application path unavailable");
  actual.resize(size);
  if (actual.rfind(L"\\\\?\\",0)==0) actual.erase(0,4);
  if (!same(actual,expected) || fileDigest(file)!=utf8(wantedDigest))
    throw std::runtime_error("application file identity changed");
}
/** 中文：临时增加再恢复挂起计数，要求原计数恰为一且恢复结果恰为二；既确认主线程仍独占挂起又不改变最终计数。 English: Temporarily increment/restore suspension count, requiring prior one/restored two to prove exclusive primary-thread suspension without changing its final count. 参数声明 / Declared parameters: HANDLE thread. */
static void primarySuspended(HANDLE thread) {
  const DWORD previous=SuspendThread(thread);
  if (previous==DWORD(-1)) throw std::runtime_error("primary thread suspension unavailable");
  const DWORD restored=ResumeThread(thread);
  if (previous!=1 || restored!=2) throw std::runtime_error("primary thread is no longer exclusively suspended");
}
/** 中文：只读校验 PE、架构、子系统和可选 CLR 头；纯 IL/AnyCPU 按实际主机位数判断，拒绝混合原生 CLR、歧义 RVA 和不支持架构，创建前不执行映像。 English: Read-only validate PE/architecture/subsystem/optional CLR headers. Resolve pure-IL/AnyCPU width against the host, rejecting mixed-native CLR, ambiguous RVAs/unsupported architectures without executing the image before creation. 参数声明 / Declared parameters: HANDLE file. */
static void selectedExecutable(HANDLE file) {
  LARGE_INTEGER size{};
  if(!GetFileSizeEx(file,&size) || size.QuadPart<64)throw std::runtime_error("executable header unavailable");
  /** 中文：从已固定文件按范围核对后精确读取请求字节，短读或越界返回 false，供 PE/CLR 头解析。 English: Range-check and exactly read requested bytes from the pinned file; short/out-of-range reads return false for PE/CLR parsing. 参数声明 / Declared parameters: uint64_t offset,void* output,DWORD length. */
  const auto read=[&](uint64_t offset,void* output,DWORD length) {
    if(offset>uint64_t(size.QuadPart) || length>uint64_t(size.QuadPart)-offset)return false;
    LARGE_INTEGER position{};position.QuadPart=offset;DWORD count=0;
    return SetFilePointerEx(file,position,nullptr,FILE_BEGIN) &&
      ReadFile(file,output,length,&count,nullptr) && count==length;
  };
  IMAGE_DOS_HEADER dos{};DWORD signature=0;IMAGE_FILE_HEADER header{};WORD magic=0;
  if(!read(0,&dos,sizeof(dos)) || dos.e_magic!=IMAGE_DOS_SIGNATURE || dos.e_lfanew<sizeof(dos) ||
      dos.e_lfanew>1048576 || !read(dos.e_lfanew,&signature,sizeof(signature)) || signature!=IMAGE_NT_SIGNATURE ||
      !read(dos.e_lfanew+4,&header,sizeof(header)) || !read(dos.e_lfanew+24,&magic,sizeof(magic)) ||
      !(header.Characteristics&IMAGE_FILE_EXECUTABLE_IMAGE) || header.Characteristics&IMAGE_FILE_DLL ||
      header.NumberOfSections>96)
    throw std::runtime_error("controlled early initialization requires an x86/x64 executable");
  /** 中文：校验当前位数的 PE 可选头并检查 CLR 段映射、纯 IL 标志及入口 token，按 AnyCPU 标志核对有效位数。 English: Validate the width-specific PE optional header and CLR section mapping/pure-IL flags/entry token, resolving effective width from AnyCPU flags. 参数声明 / Declared parameters: const auto& optional,unsigned width. */
  const auto inspect=[&](const auto& optional,unsigned width) {
    if(header.SizeOfOptionalHeader!=sizeof(optional) || optional.NumberOfRvaAndSizes<16 ||
        (optional.Subsystem!=IMAGE_SUBSYSTEM_WINDOWS_GUI && optional.Subsystem!=IMAGE_SUBSYSTEM_WINDOWS_CUI))
      throw std::runtime_error("executable optional header unavailable");
    const auto cor=optional.DataDirectory[IMAGE_DIRECTORY_ENTRY_COM_DESCRIPTOR];
    if(cor.VirtualAddress || cor.Size) {
      // Pure IL includes x86, x64 and AnyCPU. Reject native/mixed-mode CLR and
      // ambiguous on-disk RVAs before creating a process or publishing ownership.
      struct CorHeader { DWORD cb; WORD major,minor; IMAGE_DATA_DIRECTORY metadata;
        DWORD flags,entry; IMAGE_DATA_DIRECTORY resources,strongName,codeManager,vtable,exports,native; };
      static_assert(sizeof(CorHeader)==72,"CLR header ABI");
      if(!cor.VirtualAddress || cor.Size<sizeof(CorHeader) || !header.NumberOfSections ||
          uint64_t(cor.VirtualAddress)+cor.Size>optional.SizeOfImage)
        throw std::runtime_error("CLR executable header unavailable");
      uint64_t location=0;unsigned matches=0;
      for(unsigned index=0;index<header.NumberOfSections;++index) {
        IMAGE_SECTION_HEADER section{};
        if(!read(uint64_t(dos.e_lfanew)+24+header.SizeOfOptionalHeader+index*sizeof(section),&section,sizeof(section)))
          throw std::runtime_error("CLR executable sections unavailable");
        if(cor.VirtualAddress>=section.VirtualAddress &&
            uint64_t(cor.VirtualAddress)-section.VirtualAddress+cor.Size<=section.SizeOfRawData) {
          location=uint64_t(section.PointerToRawData)+cor.VirtualAddress-section.VirtualAddress;++matches;
        }
      }
      CorHeader cli{};
      if(matches!=1 || !read(location,&cli,sizeof(cli)) || cli.cb!=sizeof(cli) || !cli.metadata.VirtualAddress ||
          !cli.metadata.Size || uint64_t(cli.metadata.VirtualAddress)+cli.metadata.Size>optional.SizeOfImage ||
          !(cli.flags&1) || cli.flags&~DWORD(0x3000b) || cli.native.VirtualAddress || cli.native.Size ||
          !(cli.entry&0xffffff) || ((cli.entry>>24)!=6 && (cli.entry>>24)!=0x26))
        throw std::runtime_error("controlled early initialization requires a pure IL CLR executable");
      if(width==64 && cli.flags&(2|0x20000))throw std::runtime_error("x64 CLR executable has conflicting architecture flags");
      if(width==32 && !(cli.flags&(2|0x20000))) {
        SYSTEM_INFO native{};GetNativeSystemInfo(&native);
        if(native.wProcessorArchitecture==PROCESSOR_ARCHITECTURE_AMD64)width=64;
        else if(native.wProcessorArchitecture!=PROCESSOR_ARCHITECTURE_INTEL)
          throw std::runtime_error("AnyCPU requires an x86/x64 Windows host");
      }
    }
    if(width!=sizeof(void*)*8)throw std::runtime_error("controlled executable requires its matching x86/x64 helper");
  };
  if(header.Machine==IMAGE_FILE_MACHINE_I386 && magic==IMAGE_NT_OPTIONAL_HDR32_MAGIC) {
    IMAGE_OPTIONAL_HEADER32 optional{};
    if(!read(dos.e_lfanew+24,&optional,sizeof(optional)))throw std::runtime_error("executable header unavailable");
    inspect(optional,32);
  } else if(header.Machine==IMAGE_FILE_MACHINE_AMD64 && magic==IMAGE_NT_OPTIONAL_HDR64_MAGIC) {
    IMAGE_OPTIONAL_HEADER64 optional{};
    if(!read(dos.e_lfanew+24,&optional,sizeof(optional)))throw std::runtime_error("executable header unavailable");
    inspect(optional,64);
  } else throw std::runtime_error("controlled early initialization requires an x86/x64 executable");
}
/** 中文：把完整 DLL 路径转当前 Windows 导入编码并往返核对，拒绝替换或最佳匹配造成的路径歧义。 English: Convert the full DLL path to the current Windows import encoding and verify its round trip, rejecting substitution/best-fit ambiguity. 参数声明 / Declared parameters: const std::wstring& library. */
static std::string importPath(const std::wstring& library) {
  if(library.size()<7 || library.size()>=MAX_PATH || library[1]!=L':' || library[2]!=L'\\' ||
      !same(library.substr(library.size()-4),L".dll"))throw std::runtime_error("early policy requires a complete DLL path");
  // Detours writes narrow PE import names. Reject a lossy conversion rather
  // than load an alias, short path, or another library under the active ACP.
  const UINT encoding=GetACP();BOOL substituted=FALSE;
  const DWORD flags=encoding==CP_UTF8?WC_ERR_INVALID_CHARS:WC_NO_BEST_FIT_CHARS;
  BOOL* used=encoding==CP_UTF8?nullptr:&substituted;
  const int length=WideCharToMultiByte(encoding,flags,library.data(),int(library.size()),nullptr,0,nullptr,used);
  if(!length || substituted)throw std::runtime_error("early DLL path cannot be represented by the Windows import encoding");
  std::string result(length,'\0');
  if(!WideCharToMultiByte(encoding,flags,library.data(),int(library.size()),result.data(),length,nullptr,used) || substituted)
    throw std::runtime_error("early DLL path cannot be represented by the Windows import encoding");
  std::wstring restored(library.size(),L'\0');
  const int characters=MultiByteToWideChar(encoding,MB_ERR_INVALID_CHARS,result.data(),length,restored.data(),int(restored.size()));
  if(characters!=int(library.size()) || restored!=library)
    throw std::runtime_error("early DLL path cannot be represented by the Windows import encoding");
  return result;
}
/** 中文：检查重定向元数据是否存在，只有文件或路径确实不存在才返回 false，访问错误必须抛出而非放行。 English: Check redirection-metadata existence, returning false only for definite file/path absence and throwing on access errors rather than permitting them. 参数声明 / Declared parameters: const std::wstring& path. */
static bool exists(const std::wstring& path) {
  if(GetFileAttributesW(path.c_str())!=INVALID_FILE_ATTRIBUTES)return true;
  const DWORD error=GetLastError();
  if(error!=ERROR_FILE_NOT_FOUND && error!=ERROR_PATH_NOT_FOUND)
    throw std::runtime_error("early dependency redirection metadata unavailable");
  return false;
}
/** 中文：识别策略 DLL、固定系统依赖、当前 KnownDLL 集合及 API-set 名称，供激活图拒绝重定向保护依赖。 English: Recognize the policy DLL, fixed system dependencies/current KnownDLL set/API-set names for rejecting protected dependency redirection in activation graphs. 参数声明 / Declared parameters: const std::wstring& path,const std::wstring& library. */
static bool policyDependency(const std::wstring& path,const std::wstring& library) {
  const auto name=path.substr(path.find_last_of(L"\\/")+1);
  const auto policy=library.substr(library.find_last_of(L"\\/")+1);
  if(same(name,policy))return true;
  const std::wstring protectedNames[]{L"kernel32.dll",L"kernelbase.dll",L"user32.dll",L"ole32.dll",L"combase.dll",L"comctl32.dll",L"advapi32.dll",L"sechost.dll",L"shell32.dll",L"windows.storage.dll",L"ucrtbase.dll",L"msvcrt.dll"};
  for(const auto& item:protectedNames)if(same(name,item))return true;
  // KnownDLL's own dependencies are also resolved from Windows. A manifest can
  // precede that resolution, so protect the current OS's entire KnownDLL set,
  // including transitive User32/OLE dependencies rather than a fixed DLL list.
  /** 中文：有界枚举当前 OS 的 64 位 KnownDLL 注册表并确认 User32/OLE 存在，失败关闭注册表并拒绝早期初始化。 English: Boundedly enumerate the current OS's sixty-four-bit KnownDLL registry, require User32/OLE and close/reject early initialization on failure. */
  static const std::vector<std::wstring> known=[]() {
    HKEY raw=nullptr;
    if(RegOpenKeyExW(HKEY_LOCAL_MACHINE,L"SYSTEM\\CurrentControlSet\\Control\\Session Manager\\KnownDLLs",0,KEY_QUERY_VALUE|KEY_WOW64_64KEY,&raw)!=ERROR_SUCCESS)
      throw std::runtime_error("Windows early system dependency list unavailable");
    std::vector<std::wstring> values;
    try {
      for(DWORD index=0;;++index) {
        wchar_t key[256]{},value[512]{};DWORD keyLength=256,length=sizeof(value),type=0;
        const LSTATUS answer=RegEnumValueW(raw,index,key,&keyLength,nullptr,&type,reinterpret_cast<BYTE*>(value),&length);
        if(answer==ERROR_NO_MORE_ITEMS)break;
        if(answer!=ERROR_SUCCESS || index>4096)throw std::runtime_error("Windows early system dependency list unavailable");
        if(type==REG_SZ && length>=sizeof(wchar_t) && length<=sizeof(value) && value[length/sizeof(wchar_t)-1]==0)values.emplace_back(value);
      }
    } catch(...) {RegCloseKey(raw);throw;}
    RegCloseKey(raw);
    if(std::none_of(values.begin(),values.end(),[](const std::wstring& item){return same(item,L"user32.dll");}) ||
        std::none_of(values.begin(),values.end(),[](const std::wstring& item){return same(item,L"ole32.dll");}))
      throw std::runtime_error("Windows early clipboard dependencies are not known system DLLs");
    return values;
  }();
  for(const auto& item:known)if(same(name,item))return true;
  return name.size()>4 && (same(name.substr(0,4),L"api-") || same(name.substr(0,4),L"ext-"));
}
/** 中文：按 Windows 查询返回长度分配激活上下文缓冲，限制 8 MiB 和最小结构长度，失败不解释不完整元数据。 English: Allocate activation-context query buffers from reported size with eight-MiB/minimum-structure bounds, rejecting incomplete metadata. 参数声明 / Declared parameters: HANDLE context,ULONG type,void* index,size_t minimum. */
static std::vector<unsigned char> activationData(HANDLE context,ULONG type,void* index,size_t minimum) {
  SIZE_T length=0;
  if(QueryActCtxW(0,context,index,type,nullptr,0,&length) || GetLastError()!=ERROR_INSUFFICIENT_BUFFER ||
      length<minimum || length>8*1024*1024)throw std::runtime_error("early activation context unavailable");
  std::vector<unsigned char> data(length);
  if(!QueryActCtxW(0,context,index,type,data.data(),data.size(),&length))
    throw std::runtime_error("early activation context unavailable");
  return data;
}
/** 中文：用禁 DTD/外部解析器且限深 128 的 XmlLite 读取 manifest 数据，识别解码后的 file 名称，拒绝保护依赖重定向；仅允许可信系统 Common Controls 例外。 English: Read manifest data through XmlLite with DTD/external resolution disabled/depth capped at 128. Inspect decoded file names, reject protected dependency redirection and allow only trusted system Common Controls exceptions. 参数声明 / Declared parameters: const void* contents,DWORD length,const std::wstring& library,bool systemControls=false. */
static void manifestXml(const void* contents,DWORD length,const std::wstring& library,bool systemControls=false) {
  if(!contents || !length || length>8*1024*1024)throw std::runtime_error("early application manifest is too large or empty");
  IStream* stream=SHCreateMemStream(static_cast<const BYTE*>(contents),length);
  IXmlReader* reader=nullptr;
  if(!stream)throw std::runtime_error("early application manifest reader unavailable");
  try {
    if(FAILED(CreateXmlReader(__uuidof(IXmlReader),reinterpret_cast<void**>(&reader),nullptr)) || !reader ||
        FAILED(reader->SetProperty(XmlReaderProperty_ConformanceLevel,XmlConformanceLevel_Document)) ||
        FAILED(reader->SetProperty(XmlReaderProperty_DtdProcessing,DtdProcessing_Prohibit)) ||
        FAILED(reader->SetProperty(XmlReaderProperty_XmlResolver,0)) ||
        FAILED(reader->SetProperty(XmlReaderProperty_MaxElementDepth,128)) || FAILED(reader->SetInput(stream)))
      throw std::runtime_error("early application manifest reader unavailable");
    XmlNodeType type{};HRESULT answer=S_OK;
    while((answer=reader->Read(&type))==S_OK) {
      if(type!=XmlNodeType_Element)continue;
      const wchar_t* name=nullptr;UINT count=0;
      if(FAILED(reader->GetLocalName(&name,&count)) || !name)
        throw std::runtime_error("early application manifest could not be verified");
      if(!same(std::wstring(name,count),L"file"))continue;
      if(reader->MoveToAttributeByName(L"name",nullptr)!=S_OK ||
          FAILED(reader->GetValue(&name,&count)) || !name || !count || count>=32768)
        throw std::runtime_error("early application manifest file name unavailable");
      // XmlLite decodes both UTF-8/UTF-16 and XML character references. No DTD,
      // external resolver, or application code is involved in this metadata read.
      const std::wstring file(name,count);
      if(policyDependency(file,library) && !(systemControls && same(file,L"comctl32.dll")))
        throw std::runtime_error("application manifest redirects an early policy dependency");
    }
    if(answer!=S_FALSE)throw std::runtime_error("early application manifest could not be verified");
  } catch(...) {if(reader)reader->Release();stream->Release();throw;}
  reader->Release();stream->Release();
}
struct ManifestResources {
  const std::wstring& library;
  bool executable;
  bool systemControls;
  unsigned count=0;
  std::exception_ptr failure;
};
/** 中文：遍历 manifest 语言资源并将异常保存为 exception_ptr，通过 FALSE 停止枚举，不让异常穿越 Win32 回调 ABI。 English: Read manifest language resources and retain exceptions as exception_ptr while returning FALSE to stop enumeration, preventing exceptions crossing the Win32 callback ABI. 参数声明 / Declared parameters: HMODULE data,LPCWSTR type,LPCWSTR name,WORD language,LONG_PTR parameter. */
static BOOL CALLBACK manifestLanguage(HMODULE data,LPCWSTR type,LPCWSTR name,WORD language,LONG_PTR parameter) {
  auto& read=*reinterpret_cast<ManifestResources*>(parameter);
  try {
    if(++read.count>1024)throw std::runtime_error("early manifest has too many resources");
    const HRSRC resource=FindResourceExW(data,type,name,language);
    const HGLOBAL loaded=resource?LoadResource(data,resource):nullptr;
    manifestXml(loaded?LockResource(loaded):nullptr,resource?SizeofResource(data,resource):0,read.library,read.systemControls);
    return TRUE;
  } catch(...) {read.failure=std::current_exception();return FALSE;}
}
/** 中文：主 EXE 只选资源 1，已解析私有程序集检查全部 manifest 语言；未知资源选择不能被当作没有重定向。 English: Select resource one for the main EXE but inspect all manifest languages in resolved private assemblies, never treating an unknown selection as no redirection. 参数声明 / Declared parameters: HMODULE data,LPCWSTR type,LPWSTR name,LONG_PTR parameter. */
static BOOL CALLBACK manifestResource(HMODULE data,LPCWSTR type,LPWSTR name,LONG_PTR parameter) {
  auto& read=*reinterpret_cast<ManifestResources*>(parameter);
  // The process root selects resource 1. A resolved private assembly image's
  // selected resource ID is not in QueryActCtx's file path; check every local
  // RT_MANIFEST resource/language rather than silently skip an unknown one.
  if(read.executable && (!IS_INTRESOURCE(name) || reinterpret_cast<uintptr_t>(name)!=1))return TRUE;
  if(!EnumResourceLanguagesExW(data,type,name,manifestLanguage,parameter,RESOURCE_ENUM_LN,0)) {
    if(!read.failure)read.failure=std::make_exception_ptr(std::runtime_error("early manifest languages unavailable"));
    return FALSE;
  }
  return TRUE;
}
/** 中文：用 DATAFILE/IMAGE_RESOURCE 或文件字节读取 manifest，完全避免执行 imports/TLS/DllMain；必需程序集资源缺失或错误均拒绝。 English: Read manifests as DATAFILE/IMAGE_RESOURCE or raw bytes without executing imports/TLS/DllMain, rejecting missing/failed required assembly metadata. 参数声明 / Declared parameters: const std::wstring& path,const std::wstring& library,bool image,bool required=false. */
static void manifestMetadata(const std::wstring& path,const std::wstring& library,bool image,bool required=false) {
  if(image) {
    // DATAFILE/IMAGE_RESOURCE maps metadata only; it never resolves application
    // imports or executes that image's DllMain/TLS during the helper's precheck.
    HMODULE data=LoadLibraryExW(path.c_str(),nullptr,LOAD_LIBRARY_AS_DATAFILE_EXCLUSIVE|LOAD_LIBRARY_AS_IMAGE_RESOURCE);
    if(!data)throw std::runtime_error("early application manifest resource unavailable");
    try {
      ManifestResources read{library,!required,controlSystemAssembly(path,true)};
      const BOOL scanned=EnumResourceNamesExW(data,MAKEINTRESOURCEW(24),manifestResource,
        reinterpret_cast<LONG_PTR>(&read),RESOURCE_ENUM_LN,0);
      if(read.failure)std::rethrow_exception(read.failure);
      if(!scanned) {
        const DWORD error=GetLastError();
        if(error!=ERROR_RESOURCE_TYPE_NOT_FOUND && error!=ERROR_RESOURCE_NAME_NOT_FOUND && error!=ERROR_RESOURCE_DATA_NOT_FOUND)
          throw std::runtime_error("early application manifest resource unavailable");
      }
      if(required && !read.count)throw std::runtime_error("resolved early assembly manifest resource unavailable");
    } catch(...) {FreeLibrary(data);throw;}
    FreeLibrary(data);return;
  }
  Handle file(CreateFileW(path.c_str(),GENERIC_READ,FILE_SHARE_READ,nullptr,OPEN_EXISTING,FILE_ATTRIBUTE_NORMAL,nullptr));
  LARGE_INTEGER length{};DWORD count=0;
  if(file.value==INVALID_HANDLE_VALUE || !GetFileSizeEx(file.value,&length) || length.QuadPart<=0 || length.QuadPart>8*1024*1024)
    throw std::runtime_error("early application manifest file unavailable");
  std::vector<unsigned char> contents(size_t(length.QuadPart));
  if(!ReadFile(file.value,contents.data(),DWORD(contents.size()),&count,nullptr) || count!=contents.size())
    throw std::runtime_error("early application manifest file unavailable");
  manifestXml(contents.data(),count,library,controlSystemAssembly(path,true));
}
/** 中文：创建只读激活上下文并遍历 OS 解析的程序集图，直接读取其 manifest XML及文件描述；ulFileCount 为零仍不证明无重定向，最终释放上下文。 English: Create a read-only activation context and inspect OS-resolved assemblies' XML/file descriptions; zero ulFileCount does not prove no redirection, and release context on every exit. 参数声明 / Declared parameters: const std::wstring& source,const std::wstring& library,bool image. */
static void activationDependencies(const std::wstring& source,const std::wstring& library,bool image) {
  manifestMetadata(source,library,image);
  ACTCTXW request{};request.cbSize=sizeof(request);request.lpSource=source.c_str();
  if(image){request.dwFlags=ACTCTX_FLAG_RESOURCE_NAME_VALID;request.lpResourceName=MAKEINTRESOURCEW(1);}
  const HANDLE context=CreateActCtxW(&request);
  if(context==INVALID_HANDLE_VALUE) {
    const DWORD error=GetLastError();
    if(image && (error==ERROR_RESOURCE_TYPE_NOT_FOUND || error==ERROR_RESOURCE_NAME_NOT_FOUND || error==ERROR_RESOURCE_DATA_NOT_FOUND))return;
    throw std::runtime_error("early application manifest could not be verified");
  }
  try {
    const auto details=activationData(context,ActivationContextDetailedInformation,nullptr,sizeof(ACTIVATION_CONTEXT_DETAILED_INFORMATION));
    const DWORD assemblies=reinterpret_cast<const ACTIVATION_CONTEXT_DETAILED_INFORMATION*>(details.data())->ulAssemblyCount;
    if(assemblies>1024)throw std::runtime_error("early activation context is too large");
    for(DWORD assembly=1;assembly<=assemblies;++assembly) {
      const auto data=activationData(context,AssemblyDetailedInformationInActivationContext,&assembly,sizeof(ACTIVATION_CONTEXT_ASSEMBLY_DETAILED_INFORMATION));
      const auto description=reinterpret_cast<const ACTIVATION_CONTEXT_ASSEMBLY_DETAILED_INFORMATION*>(data.data());
      // ulFileCount can be zero even when DLL redirection is active. Read the
      // manifests in the OS-resolved assembly graph as XML rather than treat a
      // zero enumeration as proof that no file redirection exists.
      if(!description->lpAssemblyManifestPath || !description->ulManifestPathLength || description->ulManifestPathLength>=32768)
        throw std::runtime_error("early assembly manifest path unavailable");
      const std::wstring path(description->lpAssemblyManifestPath);
      if(!same(path,source))manifestMetadata(path,library,path.size()>4 &&
        (same(path.substr(path.size()-4),L".exe") || same(path.substr(path.size()-4),L".dll")),true);
      const DWORD files=description->ulFileCount;
      if(files>65536)throw std::runtime_error("early activation context is too large");
      for(DWORD file=0;file<files;++file) {
        ACTIVATION_CONTEXT_QUERY_INDEX index{assembly,file};
        const auto item=activationData(context,FileInformationInAssemblyOfAssemblyInActivationContext,&index,sizeof(ASSEMBLY_FILE_DETAILED_INFORMATION));
        const auto information=reinterpret_cast<const ASSEMBLY_FILE_DETAILED_INFORMATION*>(item.data());
        if(!information->lpFileName || (policyDependency(information->lpFileName,library) &&
            !(controlSystemAssembly(path,true) && same(information->lpFileName,L"comctl32.dll"))))
          throw std::runtime_error("application manifest redirects an early policy dependency");
      }
    }
  } catch(...) {ReleaseActCtx(context);throw;}
  ReleaseActCtx(context);
}
/** 中文：创建前拒绝 .local、包重定向和本地 comctl32，核对内嵌/外部激活图，不通过加载应用代码验证依赖。 English: Before creation reject .local/package redirection/local comctl32 and check embedded/external activation graphs without loading application code for validation. 参数声明 / Declared parameters: const std::wstring& expected,const std::wstring& library. */
static void earlyDependencies(const std::wstring& expected,const std::wstring& library) {
  // Redirection precedes KnownDLL resolution, even for a fully qualified import.
  // Inspect manifests as data with supported SxS queries, never by loading app
  // code. Ordinary manifests/Common Controls remain supported; redirects of the
  // policy or its system dependencies must fail before the loader can run.
  policyDependency(L"verify-known-system-dependencies",library);
  if(exists(expected+L".local"))throw std::runtime_error("DLL .local redirection does not support controlled early initialization");
  if(exists(expected.substr(0,expected.find_last_of(L'\\'))+L"\\microsoft.system.package.metadata\\application.local"))
    throw std::runtime_error("packaged DLL redirection does not support controlled early initialization");
  for(const auto& folder:{expected.substr(0,expected.find_last_of(L'\\')),library.substr(0,library.find_last_of(L'\\'))})
    if(exists(folder+L"\\comctl32.dll"))throw std::runtime_error("local Common Controls does not support controlled early initialization");
  activationDependencies(expected,library,true);
  if(exists(expected+L".manifest"))activationDependencies(expected+L".manifest",library,false);
}
struct EarlyPolicy {
  Handle object;
  SakuraClipboardPolicy* data;
  std::wstring name;
  /** 中文：为精确子进程创建新的用户/System ACL 策略映射，以奇偶 sequence 发布固定构建、身份与初始规则；已有同名映射拒绝复用。 English: Create a fresh user/System-ACL policy mapping for the exact child and publish build/identity/initial rules with odd-even sequence, rejecting an existing same-name mapping. 参数声明 / Declared parameters: const wchar_t* owner,DWORD pid,uint64_t created,uint32_t flags,uint32_t maximum. */
  EarlyPolicy(const wchar_t* owner,DWORD pid,uint64_t created,uint32_t flags,uint32_t maximum):
      object(nullptr),data(nullptr),name(mapping(owner,pid,created)) {
    const auto token=user(GetCurrentProcess());wchar_t* sid=nullptr;
    if(!ConvertSidToStringSidW(reinterpret_cast<const TOKEN_USER*>(token.data())->User.Sid,&sid))
      throw std::runtime_error("early policy ACL unavailable");
    const std::wstring descriptor=L"D:P(A;;GA;;;"+std::wstring(sid)+L")(A;;GA;;;SY)";LocalFree(sid);
    PSECURITY_DESCRIPTOR security=nullptr;
    if(!ConvertStringSecurityDescriptorToSecurityDescriptorW(descriptor.c_str(),SDDL_REVISION_1,&security,nullptr))
      throw std::runtime_error("early policy ACL unavailable");
    SECURITY_ATTRIBUTES attributes{sizeof(attributes),security,FALSE};
    object.value=CreateFileMappingW(INVALID_HANDLE_VALUE,&attributes,PAGE_READWRITE,0,sizeof(SakuraClipboardPolicy),name.c_str());
    const DWORD error=GetLastError();LocalFree(security);
    if(!object.value || error==ERROR_ALREADY_EXISTS)throw std::runtime_error("fresh early policy section unavailable");
    data=static_cast<SakuraClipboardPolicy*>(MapViewOfFile(object.value,FILE_MAP_ALL_ACCESS,0,0,sizeof(SakuraClipboardPolicy)));
    if(!data)throw std::runtime_error("fresh early policy section unavailable");
    std::memset(data,0,sizeof(*data));data->sequence=1;
    data->magic=SakuraClipboardMagic;data->version=SakuraClipboardVersion;data->pid=pid;data->creationTime=created;
    data->active=1;data->flags=flags;data->maxTextBytes=maximum;std::memcpy(data->build,SAKURA_CLIPBOARD_BUILD,65);
    MemoryBarrier();InterlockedExchange(&data->sequence,2);
  }
  /** 中文：解除早期策略视图，Handle 成员随后释放映射句柄；不在析构中改变目标规则或恢复线程。 English: Unmap the early-policy view while Handle members subsequently close mapping handles; do not alter target rules/resume threads in destruction. */
  ~EarlyPolicy(){if(data)UnmapViewOfFile(data);}
  /** 中文：先拒绝不兼容动态代码/签名缓解策略，再复制固定 ABI payload 并把策略 DLL 插到导入入口；子进程仍挂起。 English: Reject incompatible dynamic-code/signature mitigations, then copy the fixed-ABI payload and insert the policy DLL into imports while the child remains suspended. 参数声明 / Declared parameters: HANDLE process,const std::string& library. */
  void insert(HANDLE process,const std::string& library) {
    PROCESS_MITIGATION_DYNAMIC_CODE_POLICY dynamic{};PROCESS_MITIGATION_BINARY_SIGNATURE_POLICY signatures{};
    if(!GetProcessMitigationPolicy(process,ProcessDynamicCodePolicy,&dynamic,sizeof(dynamic)) || dynamic.ProhibitDynamicCode ||
        !GetProcessMitigationPolicy(process,ProcessSignaturePolicy,&signatures,sizeof(signatures)) ||
        signatures.MicrosoftSignedOnly || signatures.StoreSignedOnly)
      throw std::runtime_error("process mitigation rejects early native policy injection");
    SakuraClipboardEarly input{};
    input.magic=SakuraClipboardMagic;input.version=SakuraClipboardVersion;input.pid=data->pid;input.creationTime=data->creationTime;
    std::memcpy(input.build,SAKURA_CLIPBOARD_BUILD,65);std::copy(name.begin(),name.end(),input.section);
    LPCSTR imported=library.c_str();
    if(!DetourCopyPayloadToProcess(process,SakuraClipboardEarlyGuid,&input,sizeof(input)) ||
        !DetourUpdateProcessWithDll(process,&imported,1))
      throw std::runtime_error("suspended process rejects early policy import");
  }
  /** 中文：要求早期映射已就绪、序列稳定、规则活动且构建一致，防止仅凭 DLL 出现就认为策略已接管。 English: Require ready/stable/active/same-build early mapping rather than treating DLL presence alone as successful policy takeover. */
  void ready() {
    if(data->status!=1 || data->sequence&1 || !data->active || data->magic!=SakuraClipboardMagic ||
        data->version!=SakuraClipboardVersion || std::memcmp(data->build,SAKURA_CLIPBOARD_BUILD,65)!=0)
      throw std::runtime_error("early native policy did not initialize before application imports");
  }
};
/** 中文：定位目标精确系统 ntdll 映像后调用退出线程入口，让 loader 完成原 imports/TLS 而主线程仍挂起；按模块身份计算偏移而不假设 ASLR 相同。 English: Locate the target's exact system ntdll and call its thread-exit entry to finish original imports/TLS while the primary stays suspended, deriving offsets by image identity rather than assuming equal ASLR. 参数声明 / Declared parameters: HANDLE process,DWORD pid. */
static void initializeLoader(HANDLE process,DWORD pid) {
  // The first import is already our synchronously configured policy DLL. This
  // thread lets the loader finish original application imports/TLS while the
  // primary thread remains suspended; it never starts the application entry.
  const HMODULE local=GetModuleHandleW(L"ntdll.dll");
  const auto exit=GetProcAddress(local,"RtlExitUserThread");
  // Toolhelp has no module list until this fresh process's loader runs. Locate
  // the exact same mapped system ntdll image, without assuming ASLR addresses.
  /** 中文：声明 K32GetMappedFileNameW 动态查询契约，用目标虚拟地址获取实际映像来源。 English: Declare the dynamic K32GetMappedFileNameW query contract for actual image provenance at a target virtual address. 参数声明 / Declared parameters: HANDLE,LPVOID,LPWSTR,DWORD. */
  using MappedName=DWORD(WINAPI*)(HANDLE,LPVOID,LPWSTR,DWORD);
  const auto mappedName=reinterpret_cast<MappedName>(GetProcAddress(GetModuleHandleW(L"kernel32.dll"),"K32GetMappedFileNameW"));
  wchar_t localName[32768]{};
  if(!mappedName || !mappedName(GetCurrentProcess(),local,localName,32768))
    throw std::runtime_error("system loader image unavailable");
  uintptr_t base=0,address=0;
  MEMORY_BASIC_INFORMATION information{};
  while(VirtualQueryEx(process,reinterpret_cast<void*>(address),&information,sizeof(information))==sizeof(information)) {
    if(information.State==MEM_COMMIT && information.Type==MEM_IMAGE && information.AllocationBase==information.BaseAddress) {
      wchar_t targetName[32768]{};
      if(mappedName(process,information.AllocationBase,targetName,32768) && same(localName,targetName)) {
        base=reinterpret_cast<uintptr_t>(information.AllocationBase);break;
      }
    }
    const uintptr_t next=reinterpret_cast<uintptr_t>(information.BaseAddress)+information.RegionSize;
    if(next<=address)break;address=next;
  }
  if (!local || !exit || !base) throw std::runtime_error("suspended process loader unavailable");
  Handle thread(CreateRemoteThread(process,nullptr,0,reinterpret_cast<LPTHREAD_START_ROUTINE>(
    base+(reinterpret_cast<uintptr_t>(exit)-reinterpret_cast<uintptr_t>(local))),nullptr,0,nullptr));
  if (!thread.value || WaitForSingleObject(thread.value,30000)!=WAIT_OBJECT_0 || !module(pid,L"kernel32.dll",true))
    throw std::runtime_error("suspended process initialization did not complete");
}
/** 中文：输出精确进程 PID、创建时间、映像和位数，创建时间以字符串避免 JSON 数字精度丢失。 English: Output exact PID/creation/image/width, encoding creation time as a string to avoid JSON numeric precision loss. 参数声明 / Declared parameters: DWORD pid,uint64_t created,const std::wstring& expected,unsigned architecture. */
static void printIdentity(DWORD pid,uint64_t created,const std::wstring& expected,unsigned architecture) {
  std::cout<<"{\"pid\":"<<pid<<",\"created\":\""<<created<<"\",\"image\":"<<json(expected)<<",\"bits\":"<<architecture<<'}';
}
// 服务先持久登记精确子进程，再给出对应阶段与 nonce；EOF 或错阶段直接拒绝继续。
/** 中文：仅接受标准输入中完全匹配阶段与 nonce 的授权行，EOF、错阶段或错身份都拒绝继续。 English: Accept only an exact phase/nonce authorization line from stdin, rejecting EOF/wrong phase/wrong identity. 参数声明 / Declared parameters: const std::wstring& nonce,const char* phase. */
static void permission(const std::wstring& nonce,const char* phase) {
  std::string line;
  if (!std::getline(std::cin,line) || line!=std::string(phase)+" "+utf8(nonce))
    throw std::runtime_error("controlled launch was not authorized");
}
/** 中文：刷新私有响应输出并检查流状态，交付失败抛错，让受控 Job 清理而非继续不可确认的启动。 English: Flush/check private response output, throwing on failed delivery so the controlled Job cleans up rather than continuing unconfirmed launch. */
static void published() {
  std::cout.flush();
  if(!std::cout.good())throw std::runtime_error("controlled launch response unavailable");
}
// Job 在 CreateProcess 前设置关闭即终止，覆盖子进程出现到持久授权之间的失败窗口。
/** 中文：固定 EXE/DLL 文件和摘要，创建带 kill-on-close Job 的挂起子进程；prepared 后等持久 attach 授权才插导入并跑 loader，attached 后等 resume 授权再复核身份/文件并恢复主线程，成功后解除 Job 兜底并报告 committed。任何异常仅终止本次精确 Job。 English: Pin EXE/DLL files/digests and create a suspended child in a kill-on-close Job. After prepared await durable attach permission before imports/loader; after attached await resume, reverify identities/files and resume primary, then release fallback/report committed. Any failure terminates only this exact Job. 参数声明 / Declared parameters: const wchar_t* owner,const std::wstring& expected,const std::wstring& digest, const std::wstring& library,uint32_t flags,uint32_t maximum,const std::wstring& nonce, int count,wchar_t** arguments. */
static void launch(const wchar_t* owner,const std::wstring& expected,const std::wstring& digest,
    const std::wstring& library,uint32_t flags,uint32_t maximum,const std::wstring& nonce,
    int count,wchar_t** arguments) {
  mapping(owner,1,1); mapping(nonce.c_str(),1,1);
  if (flags>15 || maximum<1024 || maximum>1048576 || count<0 || unsigned(count)>SakuraClipboardLaunchArguments)
    throw std::runtime_error("invalid controlled launch arguments");
  if (expected.size()<7 || expected[1]!=L':' || expected[2]!=L'\\' ||
      expected.find(L'\"')!=std::wstring::npos || !same(expected.substr(expected.size()-4),L".exe"))
    throw std::runtime_error("controlled launch requires a complete executable path");
  std::wstring command=clipboardArgument(expected); size_t length=0;
  for (int index=0;index<count;++index) {
    const std::wstring argument(arguments[index]); length+=argument.size();
    if (argument.size()>2048 || length>SakuraClipboardLaunchCharacters)
      throw std::runtime_error("controlled launch arguments too long");
    command+=L' ';command+=clipboardArgument(argument);
  }
  if (command.size()>=32767) throw std::runtime_error("controlled launch command too long");
  // Deny writes and replacement until the selected image is created and committed.
  Handle file(CreateFileW(expected.c_str(),GENERIC_READ,FILE_SHARE_READ,nullptr,OPEN_EXISTING,FILE_FLAG_OPEN_REPARSE_POINT,nullptr));
  if (file.value==INVALID_HANDLE_VALUE) throw std::runtime_error("application file unavailable for controlled launch");
  selectedFile(file.value,expected,digest);
  selectedExecutable(file.value);
  const auto imported=importPath(library);
  earlyDependencies(expected,library);
  Handle job(CreateJobObjectW(nullptr,nullptr));
  JOBOBJECT_EXTENDED_LIMIT_INFORMATION limits{};
  limits.BasicLimitInformation.LimitFlags=JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
  if (!job.value || !SetInformationJobObject(job.value,JobObjectExtendedLimitInformation,&limits,sizeof(limits)))
    throw std::runtime_error("controlled launch job unavailable");
  SIZE_T bytes=0; InitializeProcThreadAttributeList(nullptr,1,0,&bytes);
  std::vector<unsigned char> storage(bytes);
  auto attributes=reinterpret_cast<LPPROC_THREAD_ATTRIBUTE_LIST>(storage.data());
  if (!bytes || !InitializeProcThreadAttributeList(attributes,1,0,&bytes))
    throw std::runtime_error("controlled launch attributes unavailable");
  const BOOL assigned=UpdateProcThreadAttribute(attributes,0,PROC_THREAD_ATTRIBUTE_JOB_LIST,&job.value,sizeof(HANDLE),nullptr,nullptr);
  STARTUPINFOEXW startup{}; startup.StartupInfo.cb=sizeof(startup); startup.lpAttributeList=attributes;
  // A launched application must not keep the controller's private RPC pipes
  // open after it exits. No shell or inherited standard handle is exposed.
  startup.StartupInfo.dwFlags=STARTF_USESTDHANDLES;
  startup.StartupInfo.hStdInput=nullptr;startup.StartupInfo.hStdOutput=nullptr;startup.StartupInfo.hStdError=nullptr;
  PROCESS_INFORMATION child{};
  const auto separator=expected.find_last_of(L'\\');
  const auto directory=expected.substr(0,separator==2?3:separator);
  // The controller reports loader failures over its private RPC channel. A
  // rejected injected DLL must not leave a Windows hard-error dialog pending.
  SetErrorMode(SEM_FAILCRITICALERRORS|SEM_NOGPFAULTERRORBOX|SEM_NOOPENFILEERRORBOX);
  const BOOL created=assigned && CreateProcessW(expected.c_str(),command.data(),nullptr,nullptr,FALSE,
    CREATE_SUSPENDED|CREATE_NO_WINDOW|EXTENDED_STARTUPINFO_PRESENT|CREATE_UNICODE_ENVIRONMENT,nullptr,directory.c_str(),&startup.StartupInfo,&child);
  DeleteProcThreadAttributeList(attributes);
  if (!created) throw std::runtime_error("controlled suspended process creation failed");
  Handle process(child.hProcess),thread(child.hThread);
  try {
    const auto creation=processCreation(process.value);
    const auto architecture=bits(process.value);
    /** 中文：声明 GetPackageFullName 动态契约，以确切无包状态决定是否允许普通 EXE 启动。 English: Declare dynamic GetPackageFullName to require the exact unpackaged state for an ordinary EXE launch. 参数声明 / Declared parameters: HANDLE,UINT32*,PWSTR. */
    using InspectPackage=LONG(WINAPI*)(HANDLE,UINT32*,PWSTR);
    const auto inspectPackage=reinterpret_cast<InspectPackage>(GetProcAddress(GetModuleHandleW(L"kernel32.dll"),"GetPackageFullName"));
    UINT32 packageLength=0;
    if(!inspectPackage || inspectPackage(process.value,&packageLength,nullptr)!=APPMODEL_ERROR_NO_PACKAGE)
      throw std::runtime_error("controlled early initialization requires an unpackaged executable");
    DWORD targetSession=0,ownSession=0;
    /** 中文：在每个授权/初始化阶段重新核对创建时间、映像、架构、同用户/会话、精确 Job 成员和主线程挂起，阻止身份变化后沿用旧授权。 English: At every authorization/initialization phase reverify creation/image/architecture/user/session/exact Job membership/primary suspension so changed identity cannot reuse prior authority. */
    const auto check=[&]() {
      BOOL inJob=FALSE;
      if (!creation || architecture!=sizeof(void*)*8 || !ownUser(process.value) ||
          !IsProcessInJob(process.value,job.value,&inJob) || !inJob ||
          !ProcessIdToSessionId(child.dwProcessId,&targetSession) || !ProcessIdToSessionId(GetCurrentProcessId(),&ownSession) ||
          targetSession!=ownSession || processCreation(process.value)!=creation || !same(image(process.value),expected) ||
          WaitForSingleObject(process.value,0)!=WAIT_TIMEOUT || GetProcessIdOfThread(thread.value)!=child.dwProcessId)
        throw std::runtime_error("controlled process identity changed");
      primarySuspended(thread.value);
    };
    check();
    std::cout<<"{\"stage\":\"prepared\",\"launchId\":"<<json(nonce)<<",\"process\":";
    printIdentity(child.dwProcessId,creation,expected,architecture);std::cout<<'}'<<std::endl;published();
    permission(nonce,"attach");
    check();
    // Creating the section, changing imports and running the loader all happen
    // after the durable ownership journal has authorized this exact child.
    Handle policyFile(CreateFileW(library.c_str(),GENERIC_READ,FILE_SHARE_READ,nullptr,OPEN_EXISTING,FILE_FLAG_OPEN_REPARSE_POINT,nullptr));
    if(policyFile.value==INVALID_HANDLE_VALUE)throw std::runtime_error("early policy file unavailable");
    const auto policyDigest=fileDigest(policyFile.value);std::wstring policyHash(policyDigest.begin(),policyDigest.end());
    selectedFile(policyFile.value,library,policyHash);
    EarlyPolicy early(owner,child.dwProcessId,creation,flags,maximum);
    earlyDependencies(expected,library);
    early.insert(process.value,imported);check();
    initializeLoader(process.value,child.dwProcessId);early.ready();check();
    if(!module(child.dwProcessId,library))throw std::runtime_error("early policy loaded from an unexpected image");
    std::cout<<"{\"stage\":\"attached\",\"launchId\":"<<json(nonce)<<",\"process\":";
    printIdentity(child.dwProcessId,creation,expected,architecture);std::cout<<",\"state\":";
    state(owner,child.dwProcessId,creation,false);std::cout<<'}'<<std::endl;published();
    permission(nonce,"resume");
    check();early.ready();selectedFile(file.value,expected,digest);selectedFile(policyFile.value,library,policyHash);
    if (ResumeThread(thread.value)!=1) throw std::runtime_error("controlled primary thread could not resume");
    // Keep fail-closed Job ownership until resume succeeds. Only this fresh Job
    // is released; no existing application or system process is ever terminated.
    limits.BasicLimitInformation.LimitFlags=0;
    if (!SetInformationJobObject(job.value,JobObjectExtendedLimitInformation,&limits,sizeof(limits)))
      throw std::runtime_error("controlled launch job could not commit");
    std::cout<<"{\"stage\":\"committed\",\"launchId\":"<<json(nonce)<<",\"process\":";
    printIdentity(child.dwProcessId,creation,expected,architecture);std::cout<<'}'<<std::endl;published();
  } catch (...) {
    TerminateJobObject(job.value,1);WaitForSingleObject(process.value,30000);throw;
  }
}
#include "descendant-controller.h"
/** 中文：按严格参数数量分派 list/status/apply/launch/descendants/adopt，校验数值范围并输出统一 JSON 错误与非零退出，错误不会标成已启动。 English: Dispatch list/status/apply/launch/descendants/adopt by exact argument counts, validate numeric bounds and emit uniform JSON/nonzero exit on failure without claiming launch success. 参数声明 / Declared parameters: int argc,wchar_t** argv. */
int wmain(int argc,wchar_t** argv) {
  try {
    if(argc==3 && std::wstring(argv[1])==L"descendants"){descendantBroker(argv[2]);return 0;}
    if(argc==18 && std::wstring(argv[1])==L"adopt"){
      const auto flags=number(argv[6]),maximum=number(argv[7]),broker=number(argv[9]),suspended=number(argv[15]),parent=number(argv[16]);
      if(flags>15 || maximum>1048576 || !broker || broker>MAXDWORD || suspended>1 || !parent || parent>MAXDWORD)throw std::runtime_error("invalid descendant helper arguments");
      descendantAdopt(argv[2],argv[3],argv[4],argv[5],uint32_t(flags),uint32_t(maximum),argv[8],DWORD(broker),number(argv[10]),argv[11],argv[12],argv[13],argv[14],suspended!=0,DWORD(parent),number(argv[17]));return 0;
    }
    if (argc==2 && std::wstring(argv[1])==L"list") { list(); return 0; }
    if (argc==5 && std::wstring(argv[1])==L"status") {
      const auto pid=number(argv[3]);
      if (!pid || pid>MAXDWORD) throw std::runtime_error("invalid process ID");
      state(argv[2],DWORD(pid),number(argv[4])); return 0;
    }
    if (argc==10 && std::wstring(argv[1])==L"apply") {
      const auto pid=number(argv[3]),flags=number(argv[7]),maximum=number(argv[8]),active=number(argv[9]);
      if (!pid || pid>MAXDWORD || flags>15 || maximum>1048576 || active>1) throw std::runtime_error("invalid rule argument");
      apply(argv[2],DWORD(pid),number(argv[4]),argv[5],argv[6],uint32_t(flags),uint32_t(maximum),active!=0); return 0;
    }
    if (argc>=9 && std::wstring(argv[1])==L"launch") {
      const auto flags=number(argv[6]),maximum=number(argv[7]);
      if (flags>15 || maximum>1048576) throw std::runtime_error("invalid controlled launch rule");
      launch(argv[2],argv[3],argv[4],argv[5],uint32_t(flags),uint32_t(maximum),argv[8],argc-9,argv+9); return 0;
    }
    throw std::runtime_error("invalid native controller command");
  } catch (const std::exception& error) {
    std::wstring reason;
    for (const unsigned char c:std::string(error.what())) reason+=wchar_t(c);
    std::cout<<"{\"error\":"<<json(reason)<<",\"systemError\":"<<GetLastError()<<'}'<<std::endl;
    return 1;
  }
}
