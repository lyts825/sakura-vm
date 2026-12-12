/**
 * 客户机桌面与剪贴板共用固定软件包清单。所有依赖均已安装时，保留离线运行能力。
 * Desktop and clipboard setup reuse installed packages and leave package indexes untouched when complete.
 */
import { quote } from './shell.ts';

/** 仅接受配置完成且无错误的包。A held package is usable if its installed state is healthy. */
export function aptPrepare(packages: readonly string[], noRecommends = true) {
  const names = packages.map(quote).join(' ');
  const statusFormat = quote('${db:Status-Status} ${db:Status-Eflag}');
  return String.raw`export DEBIAN_FRONTEND=noninteractive
sakura_packages_ready=1
for sakura_package in ${names}; do
  if ! sakura_package_status=$(dpkg-query -W -f=${statusFormat} "$sakura_package" 2>/dev/null) || [ "$sakura_package_status" != 'installed ok' ]; then
    sakura_packages_ready=0
    break
  fi
done
if [ "$sakura_packages_ready" != 1 ]; then
  apt-get -o DPkg::Lock::Timeout=120 -o Acquire::Retries=2 -o Acquire::http::Timeout=30 update
  apt-get -o DPkg::Lock::Timeout=120 -o Acquire::Retries=2 -o Acquire::http::Timeout=30 install -y${noRecommends ? ' --no-install-recommends' : ''} ${names}
fi`;
}

/** 逐个检查本机包数据库。A failed or incomplete query takes the normal signed APK installation path. */
export function apkPrepare(packages: readonly string[], community = false) {
  const names = packages.map(quote).join(' ');
  const repository = community ? ' --repository https://dl-cdn.alpinelinux.org/alpine/v3.23/community' : '';
  return `sakura_packages_ready=1
for sakura_package in ${names}; do
  if ! apk info -e "$sakura_package" >/dev/null 2>&1; then
    sakura_packages_ready=0
    break
  fi
done
if [ "$sakura_packages_ready" != 1 ]; then
  apk add --no-cache --timeout 30${repository} ${names}
fi`;
}
