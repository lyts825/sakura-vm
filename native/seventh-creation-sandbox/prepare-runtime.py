"""Prepare and fingerprint a dedicated local Windows-x64 Python tool runtime."""
import hashlib
import importlib.metadata
import json
import os
import pathlib
import shutil
import subprocess
import sys
import sysconfig
import tempfile
import uuid

if sys.platform != 'win32' or sys.version_info[:2] != (3, 12):
    raise SystemExit('Requires Windows x64 CPython 3.12 and the fixed installed tool packages')
root = pathlib.Path(__file__).resolve().parents[2]
assets = root / '.tools' / 'seventh-creation'
for parent in (root, assets.parent, assets, assets / 'runtime'):
    if parent.is_symlink() or parent.is_junction():
        raise SystemExit('Runtime path must not traverse a link or junction')
if assets.exists() and not assets.is_dir():
    raise SystemExit('Runtime destination must be a directory')
assets.parent.mkdir(exist_ok=True)
source = pathlib.Path(sys.base_prefix)
packages = ['numpy', 'scipy', 'scikit-learn', 'joblib', 'narwhals', 'threadpoolctl', 'Pillow', 'PyMuPDF', 'pytesseract', 'packaging', 'pypdf']
versions = {name: importlib.metadata.version(name) for name in packages}
locked = dict(line.strip().split('==', 1) for line in (pathlib.Path(__file__).parent / 'requirements.txt').read_text(encoding='utf-8').splitlines() if line.strip() and not line.startswith('#'))
if sys.version.split()[0] != '3.12.10' or versions != locked:
    raise SystemExit('Requires exactly CPython 3.12.10 and the locally installed requirements.txt versions; no packages are installed by this script')


def prepare(stage):
    # Always copy into an empty tree. Reusing an old runtime would silently
    # turn interpreter caches and files from removed packages into assets.
    target = stage / 'runtime'
    target.mkdir(parents=True)
    for pattern in ('python.exe', 'python3.dll', 'python312.dll', 'vcruntime*.dll'):
        for path in source.glob(pattern):
            shutil.copy2(path, target / path.name)
    shutil.copy2(source / 'LICENSE.txt', target / 'LICENSE.txt')
    for name in ('DLLs', 'Lib'):
        shutil.copytree(source / name, target / name, ignore=shutil.ignore_patterns('site-packages', '__pycache__', '*.pyc', '*.pyo', 'test', 'tests', 'idlelib', 'tkinter', 'turtledemo', 'ensurepip'))
    site = pathlib.Path(sysconfig.get_path('purelib'))
    out = target / 'Lib' / 'site-packages'
    out.mkdir(exist_ok=True)
    for name in ('numpy', 'numpy.libs', 'scipy', 'scipy.libs', 'sklearn', 'sklearn.libs', 'joblib', 'narwhals', 'threadpoolctl.py', 'PIL', 'pillow.libs', 'pymupdf', 'pytesseract', 'packaging', 'pypdf'):
        path = site / name
        if not path.exists():
            continue
        if path.is_dir():
            shutil.copytree(path, out / name, ignore=shutil.ignore_patterns('__pycache__', '*.pyc', '*.pyo', 'tests', 'test'))
        else:
            shutil.copy2(path, out / name)
    for path in site.glob('*.dist-info'):
        if path.name.split('-')[0].lower() in ('numpy', 'scipy', 'scikit_learn', 'joblib', 'narwhals', 'threadpoolctl', 'pillow', 'pymupdf', 'pytesseract', 'packaging', 'pypdf'):
            shutil.copytree(path, out / path.name, ignore=shutil.ignore_patterns('__pycache__', '*.pyc', '*.pyo'))
    worker = root / 'apps/controller/src/seventh-creation-native-worker.py'
    shutil.copy2(worker, target / worker.name)
    shutil.copy2(worker, stage / worker.name)
    tesseract = pathlib.Path('C:/Program Files/Tesseract-OCR')
    tesseract_version = subprocess.run([str(tesseract / 'tesseract.exe'), '--version'], capture_output=True, text=True, check=True, creationflags=subprocess.CREATE_NO_WINDOW).stdout.splitlines()[0].strip()
    if tesseract_version != 'tesseract v5.4.0.20240606':
        raise SystemExit('Requires locally installed Tesseract v5.4.0.20240606 at C:/Program Files/Tesseract-OCR')
    tessout = target / 'tesseract'
    tessout.mkdir(exist_ok=True)
    for pattern in ('tesseract.exe', '*.dll'):
        for path in tesseract.glob(pattern):
            shutil.copy2(path, tessout / path.name)
    (tessout / 'tessdata').mkdir(exist_ok=True)
    for name in ('eng.traineddata', 'osd.traineddata'):
        shutil.copy2(tesseract / 'tessdata' / name, tessout / 'tessdata' / name)
    shutil.copytree(tesseract / 'doc', tessout / 'doc')
    compiler = pathlib.Path(os.environ['SystemRoot']) / 'Microsoft.NET' / 'Framework64' / 'v4.0.30319' / 'csc.exe'
    native_source = root / 'native' / 'seventh-creation-sandbox' / 'Program.cs'
    native_digest = hashlib.sha256(native_source.read_bytes()).hexdigest()
    previous = {}
    try:
        previous = json.loads((assets / 'runtime-manifest.json').read_text(encoding='utf-8'))
    except (OSError, ValueError):
        pass
    old_helper = assets / 'sandbox.exe'
    helper = stage / 'sandbox.exe'
    if (isinstance(previous, dict) and previous.get('sourceSha256') == native_digest
            and old_helper.is_file() and not old_helper.is_symlink()
            and previous.get('helperSha256') == hashlib.sha256(old_helper.read_bytes()).hexdigest()):
        shutil.copy2(old_helper, helper)
    else:
        subprocess.run([str(compiler), '/nologo', '/platform:x64', '/optimize+', '/r:System.Web.Extensions.dll', '/out:' + str(helper), str(native_source)], check=True, creationflags=subprocess.CREATE_NO_WINDOW)
    files = []
    for path in sorted(target.rglob('*')):
        if path.is_symlink() or path.is_junction() or path.suffix.lower() in ('.pyc', '.pyo') or '__pycache__' in path.parts:
            raise SystemExit('Unexpected runtime link or bytecode cache: ' + str(path))
        if path.is_file():
            files.append({'path': path.relative_to(target).as_posix(), 'bytes': path.stat().st_size,
                          'sha256': hashlib.sha256(path.read_bytes()).hexdigest()})
    manifest = {
        'schemaVersion': 1, 'platform': 'win32', 'architecture': 'x64', 'backend': 'windows-appcontainer-job',
        'sessionProtocol': 'guarded-native/1', 'python': sys.version.split()[0], 'packages': versions,
        'tesseract': {'version': tesseract_version, 'languages': ['eng', 'osd'], 'license': 'tesseract/doc/LICENSE'},
        'sourceSha256': native_digest, 'helperSha256': hashlib.sha256(helper.read_bytes()).hexdigest(),
        'workerSha256': hashlib.sha256(worker.read_bytes()).hexdigest(),
        'runtimeBytes': sum(item['bytes'] for item in files), 'files': files,
    }
    (stage / 'runtime-manifest.json').write_text(json.dumps(manifest, indent=2), encoding='utf-8')
    return manifest


def verify(directory):
    # Use the same completeness, source and digest checks as the release build.
    script = """
        import { verifySeventhNative } from './scripts/seventh-runtime-assets.mjs';
        await verifySeventhNative(process.argv[1], {
            worker: 'apps/controller/src/seventh-creation-native-worker.py',
            source: 'native/seventh-creation-sandbox/Program.cs',
        });
    """
    subprocess.run(['node', '--input-type=module', '-e', script, str(directory)], cwd=root, check=True,
                   creationflags=subprocess.CREATE_NO_WINDOW)


def publish(stage):
    verify(stage)
    previous = None
    if assets.exists():
        if assets.is_symlink() or assets.is_junction() or not assets.is_dir():
            raise SystemExit('Runtime destination changed before publication')
        current = assets / 'runtime-manifest.json'
        if current.is_file() and not current.is_symlink() and current.read_bytes() == (stage / current.name).read_bytes():
            try:
                verify(assets)
                return
            except subprocess.CalledProcessError:
                pass  # An incomplete installation still needs replacement.
        previous = assets.with_name('.seventh-creation-previous-' + uuid.uuid4().hex)
        assets.rename(previous)
    try:
        stage.rename(assets)
    except OSError:
        if previous is not None and not assets.exists():
            previous.rename(assets)
        raise
    if previous is not None:
        print('Previous runtime retained at ' + str(previous), file=sys.stderr)


with tempfile.TemporaryDirectory(prefix='.seventh-creation-build-', dir=assets.parent) as directory:
    staging = pathlib.Path(directory) / 'assets'
    manifest = prepare(staging)
    publish(staging)
print(json.dumps({key: value for key, value in manifest.items() if key != 'files'}))
