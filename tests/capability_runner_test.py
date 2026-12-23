# 模块职责：能力执行器回归：校验请求和能力策略，在受控执行环境核对返回与拒绝。
# Module: Capability-runner regression: validate requests and capability policy, checking results and rejection in a controlled execution environment.
# 阅读方式：按初始化、具名辅助函数与测试情景阅读；便携模型与模拟接口不能证明真实 Linux 隔离。
# Reading guide: Follow initialization, named helpers and cases; portable models and substituted interfaces do not attest real Linux isolation.
import importlib.util
import json
import os
from pathlib import Path
import subprocess
import shutil
import sys
import tempfile
import socket
import threading
import time
import unittest
from unittest.mock import patch

sys.dont_write_bytecode = True
source = Path(__file__).resolve().parents[1] / 'apps/controller/src/engineering-runner.py'
spec = importlib.util.spec_from_file_location('capability_runner', source)
runner = importlib.util.module_from_spec(spec)
spec.loader.exec_module(runner)


class Capabilities(unittest.TestCase):
    # 中文功能：准备本用例的独立目录与状态，使用例之间的输入和失败注入相互隔离。
    # English: Prepare a private directory and state for this case so inputs and injected failures are isolated between cases.
    # 输入 / Inputs: self。
    # 结果：无显式返回值；效果通过模型状态、断言或异常观察。
    # Result: No explicit return value; effects are observed through model state, assertions or exceptions.
    # 状态影响 / State effects: `self.directory`, `self.root`. Follow the actual model assignments / 以模型中的实际赋值为准。
    # 协作入口 / Collaborators: `tempfile.TemporaryDirectory`, `Path`.
    def setUp(self):
        self.directory = tempfile.TemporaryDirectory(prefix='sakura-capability-test-')
        self.root = Path(self.directory.name)

    # 中文功能：执行测试或夹具中的关闭、释放、删除或终止步骤；实际对象及拒绝条件以函数体为准。
    # English: Perform closing, release, removal or termination within the test/model; the body defines the affected objects and rejection conditions.
    # 输入 / Inputs: self。
    # 结果：无显式返回值；效果通过模型状态、断言或异常观察。
    # Result: No explicit return value; effects are observed through model state, assertions or exceptions.
    # 协作入口 / Collaborators: `self.directory.cleanup`.
    def tearDown(self):
        self.directory.cleanup()

    # 中文功能：修改受控文件系统或持久化测试状态，用于安排事务提交、归属变化和故障情景。
    # English: Modify the controlled filesystem or persisted test state to arrange transaction commits, ownership changes and fault cases.
    # 输入 / Inputs: self, name, value。
    # 结果：返回分支计算值（`file`），实际类型由实现及使用处约定。
    # Result: Return the branch-computed value (`file`); its implementation and call sites define the actual type.
    # 协作入口 / Collaborators: `file.parent.mkdir`, `file.write_text`.
    def write(self, name, value):
        file = self.root / name
        file.parent.mkdir(parents=True, exist_ok=True)
        file.write_text(value, encoding='utf-8')
        return file

    # 中文功能：提供受控执行或协议入口，根据模型输入产生结果、状态变化或可观察失败。
    # English: Provide a controlled execution/protocol entry that produces results, state changes or observable failure from model inputs.
    # 输入 / Inputs: self, operation, **parameters。
    # 结果：返回分支计算值（`runner.capability_execute(self.root, operation, parameters)`），实际类型由实现及使用处约定。
    # Result: Return the branch-computed value (`runner.capability_execute(self.root, operation, parameters)`); its implementation and call sites define the actual type.
    # 协作入口 / Collaborators: `runner.capability_execute`.
    def execute(self, operation, **parameters):
        return runner.capability_execute(self.root, operation, parameters)

    # 中文功能：安排该边界情景的输入并执行断言，验证生产辅助流程或受控模型的对应行为。
    # English: Arrange inputs and assertions for this boundary case, verifying the corresponding production-helper or controlled-model behavior.
    # 输入 / Inputs: self。
    # 结果：无显式返回值；效果通过模型状态、断言或异常观察。
    # Result: No explicit return value; effects are observed through model state, assertions or exceptions.
    # 协作入口 / Collaborators: `socket.socket`, `listener.bind`, `listener.getsockname`, `listener.listen`.
    def test_network_diagnostics_probe_real_dns_tcp_tls_failure_and_closed_port(self):
        with socket.socket() as listener:
            listener.bind(('127.0.0.1', 0))
            port = listener.getsockname()[1]
            listener.listen(4)
            listener.settimeout(35)

            # 中文功能：完成该测试辅助步骤并交付其计算结果或可观察状态，供相邻验证流程复用。
            # English: Perform this test-helper step and expose its computed result or observable state for reuse by adjacent verification flows.
            # 输入 / Inputs: 无 / none。
            # 结果：无显式返回值；效果通过模型状态、断言或异常观察。
            # Result: No explicit return value; effects are observed through model state, assertions or exceptions.
            # 协作入口 / Collaborators: `range`, `listener.accept`, `connection.sendall`.
            def refuse_tls():
                for _ in range(2):
                    connection, _ = listener.accept()
                    with connection:
                        connection.sendall(b'HTTP/1.1 200 OK\r\nContent-Length: 0\r\n\r\n')

            # Keep real hostname resolution coverage separate from this IPv4-only
            # listener: a rejected ::1 attempt can consume the probe deadline on Windows.
            dns = self.execute('network-diagnostics', target='localhost', port=port,
                               probes=['dns'], timeout=15)
            worker = threading.Thread(target=refuse_tls, daemon=True)
            worker.start()
            result = self.execute('network-diagnostics', target='127.0.0.1', port=port,
                                  probes=['tcp', 'https'], timeout=15)
            worker.join(16)
            self.assertFalse(worker.is_alive())
            self.assertEqual([row['code'] for row in dns['results'] + result['results']], [0, 0, 1], (dns, result))
            self.assertEqual(result['code'], 1)
            self.assertIn('127.0.0.1', dns['results'][0]['addresses'])
            self.assertNotIn('HTTP/1.1', json.dumps(result))
        closed = self.execute('network-diagnostics', target='127.0.0.1', port=port, probes=['tcp'], timeout=2)
        self.assertEqual(closed['code'], 1)

    # 中文功能：安排该边界情景的输入并执行断言，验证生产辅助流程或受控模型的对应行为。
    # English: Arrange inputs and assertions for this boundary case, verifying the corresponding production-helper or controlled-model behavior.
    # 输入 / Inputs: self。
    # 结果：无显式返回值；效果通过模型状态、断言或异常观察。
    # Result: No explicit return value; effects are observed through model state, assertions or exceptions.
    # 协作入口 / Collaborators: `socket.socket`, `listener.bind`, `listener.listen`, `listener.settimeout`.
    # 设计思路：将主体计算与 finally 收尾分开，使返回和异常路径经过相同收尾步骤。
    # Design: Separate body computation from finally-based finalization so return and exception paths share the same finalization step.
    def test_network_diagnostics_deadline_terminates_stalled_https(self):
        with socket.socket() as listener:
            listener.bind(('127.0.0.1', 0))
            listener.listen(1)
            listener.settimeout(20)
            release = threading.Event()
            connected = threading.Event()

            # 中文功能：完成该测试辅助步骤并交付其计算结果或可观察状态，供相邻验证流程复用。
            # English: Perform this test-helper step and expose its computed result or observable state for reuse by adjacent verification flows.
            # 输入 / Inputs: 无 / none。
            # 结果：无显式返回值；效果通过模型状态、断言或异常观察。
            # Result: No explicit return value; effects are observed through model state, assertions or exceptions.
            # 协作入口 / Collaborators: `listener.accept`, `release.wait`.
            def stall():
                connection, _ = listener.accept()
                with connection:
                    connected.set()
                    release.wait(20)

            worker = threading.Thread(target=stall, daemon=True)
            worker.start()
            started = time.monotonic()
            try:
                result = self.execute('network-diagnostics', target='127.0.0.1', port=listener.getsockname()[1],
                                      probes=['https'], timeout=12)
                self.assertEqual(result['code'], 1)
                self.assertTrue(connected.is_set(), 'TLS probe must reach the stalled listener')
                self.assertLess(time.monotonic() - started, 14)
            finally:
                release.set()
                worker.join(5)
            # Keep the minimum deadline assertion even on a slow emulator where
            # the subprocess may use its whole second starting the interpreter.
            started = time.monotonic()
            short = self.execute('network-diagnostics', target='127.0.0.1', port=listener.getsockname()[1],
                                 probes=['https'], timeout=1)
            self.assertEqual(short['code'], 1)
            self.assertLess(time.monotonic() - started, 3)

    # 中文功能：安排该边界情景的输入并执行断言，验证生产辅助流程或受控模型的对应行为。
    # English: Arrange inputs and assertions for this boundary case, verifying the corresponding production-helper or controlled-model behavior.
    # 输入 / Inputs: self。
    # 结果：无显式返回值；效果通过模型状态、断言或异常观察。
    # Result: No explicit return value; effects are observed through model state, assertions or exceptions.
    # 协作入口 / Collaborators: `self.execute`, `self.assertEqual`, `self.assertIn`, `unittest.skipUnless`.
    @unittest.skipUnless(shutil.which('ip'), 'requires Linux iproute2 or BusyBox ip')
    def test_network_diagnostics_resolves_a_real_local_route(self):
        result = self.execute('network-diagnostics', target='127.0.0.1', probes=['route'], timeout=15)
        self.assertEqual(result['code'], 0, result)
        self.assertIn('127.0.0.1', result['results'][0]['routes'][0]['output'])

    # 中文功能：安排该边界情景的输入并执行断言，验证生产辅助流程或受控模型的对应行为。
    # English: Arrange inputs and assertions for this boundary case, verifying the corresponding production-helper or controlled-model behavior.
    # 输入 / Inputs: self。
    # 结果：无显式返回值；效果通过模型状态、断言或异常观察。
    # Result: No explicit return value; effects are observed through model state, assertions or exceptions.
    # 协作入口 / Collaborators: `self.write`, `dict`, `json.dumps`, `self.execute`.
    def test_dependency_graph_resolves_nested_and_shared_packages_without_running_scripts(self):
        self.write('package.json', '{"name":"fixture"}')
        lock = dict(name='fixture', lockfileVersion=3, packages={
            '': dict(dependencies={'a': '^1', 'b': '^2'}),
            'node_modules/a': dict(version='1.0.0', dependencies={'b': '^1', 'optional-missing': '^1'}),
            'node_modules/b': dict(version='2.0.0'),
            'node_modules/a/node_modules/b': dict(version='1.2.0')})
        self.write('package-lock.json', json.dumps(lock))
        report = self.execute('dependency-report', manager='auto', updates=False)
        self.assertEqual(len(report['nodes']), 4)
        edge = next(item for item in report['edges'] if item['source'] == 'node_modules/a' and item['name'] == 'b')
        self.assertEqual(edge['target'], 'node_modules/a/node_modules/b')
        self.assertIsNone(next(item for item in report['edges'] if item['name'] == 'optional-missing')['target'])
        self.assertFalse(report['updatesChecked'])

    # 中文功能：安排该边界情景的输入并执行断言，验证生产辅助流程或受控模型的对应行为。
    # English: Arrange inputs and assertions for this boundary case, verifying the corresponding production-helper or controlled-model behavior.
    # 输入 / Inputs: self。
    # 结果：无显式返回值；效果通过模型状态、断言或异常观察。
    # Result: No explicit return value; effects are observed through model state, assertions or exceptions.
    # 协作入口 / Collaborators: `dict`, `json.dumps`, `self.write`, `patch.object`.
    # 设计思路：用显式模型状态和受控适配调用排列边界情景，测试只依据其断言证明相应模型行为，不能外推真实系统权限。
    # Design: Arrange boundary cases with explicit model state and controlled adapters. Assertions establish the corresponding model behavior without attesting real system privileges.
    def test_dependency_bot_scans_applies_and_restores_reviewed_npm_upgrade(self):
        manifest = dict(name='fixture', version='1.0.0', dependencies={'is-number': '^1.0.0'},
                        scripts={'postinstall': 'exit 77'})
        lock = dict(name='fixture', lockfileVersion=3, packages={
            '': dict(name='fixture', version='1.0.0', dependencies={'is-number': '^1.0.0'}),
            'node_modules/is-number': dict(version='1.0.0')})
        original_manifest = json.dumps(manifest)
        original_lock = json.dumps(lock)
        self.write('package.json', original_manifest)
        self.write('package-lock.json', original_lock)
        commands = []

        # 中文功能：完成该测试辅助步骤并交付其计算结果或可观察状态，供相邻验证流程复用。
        # English: Perform this test-helper step and expose its computed result or observable state for reuse by adjacent verification flows.
        # 输入 / Inputs: args, cwd = None, **_。
        # 结果：返回分支计算值（`dict(code=1, stdout=json.dumps({'is-number': {'wanted': '1.1.0', 'latest': '2.0.0'}}), stderr='') / dict(code=0, stdout='"1.1.0"', stderr='')`），实际类型由实现及使用处约定。
        # Result: Return the branch-computed value (`dict(code=1, stdout=json.dumps({'is-number': {'wanted': '1.1.0', 'latest': '2.0.0'}}), stderr='') / dict(code=0, stdout='"1.1.0"', stderr='')`); its implementation and call sites define the actual type.
        # 状态影响 / State effects: `staged_manifest['dependencies']['is-number']`, `staged_lock['packages']['']['dependencies']['is-number']`, `staged_lock['packages']['node_modules/is-number']['version']`. Follow the actual model assignments / 以模型中的实际赋值为准。
        # 协作入口 / Collaborators: `commands.append`, `dict`, `json.dumps`, `self.assertEqual`.
        def npm(args, cwd=None, **_):
            commands.append(args)
            if args[1] == 'outdated':
                return dict(code=1, stdout=json.dumps({'is-number': {'wanted': '1.1.0', 'latest': '2.0.0'}}), stderr='')
            if args[1] == 'view':
                return dict(code=0, stdout='"1.1.0"', stderr='')
            self.assertEqual(args[1], 'install')
            self.assertIn('--ignore-scripts', args)
            self.assertIn('--package-lock-only', args)
            self.assertIn('--save-prod', args)
            staged_manifest = json.loads((cwd / 'package.json').read_text())
            staged_lock = json.loads((cwd / 'package-lock.json').read_text())
            staged_manifest['dependencies']['is-number'] = '1.1.0'
            staged_lock['packages']['']['dependencies']['is-number'] = '1.1.0'
            staged_lock['packages']['node_modules/is-number']['version'] = '1.1.0'
            (cwd / 'package.json').write_text(json.dumps(staged_manifest))
            (cwd / 'package-lock.json').write_text(json.dumps(staged_lock))
            return dict(code=0, stdout='', stderr='')

        with patch.object(runner, 'run', side_effect=npm):
            scan = self.execute('dependency-bot', mode='scan', allowMajor=False)
            self.assertEqual(scan['candidates'][0]['target'], '1.1.0')
            self.assertEqual(scan['candidates'][0]['change'], 'minor')
            self.assertEqual(self.write('package.json', original_manifest).read_text(), original_manifest)
            with self.assertRaises(runner.Failure):
                self.execute('dependency-bot', mode='apply', planId='0' * 64, allowMajor=False)
            result = self.execute('dependency-bot', mode='apply', planId=scan['candidates'][0]['planId'], allowMajor=False)
            self.assertEqual(result['updated']['target'], '1.1.0')
            self.assertEqual(self.execute('dependency-bot', mode='status')['directDependencies'], 1)
            with self.assertRaises(runner.Failure):
                self.execute('dependency-bot', mode='apply', planId=scan['candidates'][0]['planId'], allowMajor=False)
            restored = self.execute('dependency-bot', mode='restore', revisionId=result['revisionId'])
            self.assertEqual(restored['restoredFrom'], result['revisionId'])
            self.assertEqual((self.root / 'package.json').read_text(), original_manifest)
            self.assertEqual((self.root / 'package-lock.json').read_text(), original_lock)
        self.assertEqual(len([args for args in commands if args[1] == 'install']), 1)

    # 中文功能：安排该边界情景的输入并执行断言，验证生产辅助流程或受控模型的对应行为。
    # English: Arrange inputs and assertions for this boundary case, verifying the corresponding production-helper or controlled-model behavior.
    # 输入 / Inputs: self。
    # 结果：无显式返回值；效果通过模型状态、断言或异常观察。
    # Result: No explicit return value; effects are observed through model state, assertions or exceptions.
    # 状态影响 / State effects: `manifest['description']`. Follow the actual model assignments / 以模型中的实际赋值为准。
    # 协作入口 / Collaborators: `dict`, `self.write`, `json.dumps`, `patch.object`.
    def test_dependency_bot_refuses_changed_source_and_recovers_interrupted_publication(self):
        manifest = dict(name='fixture', dependencies={'sample': '^1.0.0'})
        lock = dict(lockfileVersion=3, packages={'': dict(dependencies={'sample': '^1.0.0'}),
                                                 'node_modules/sample': dict(version='1.0.0')})
        self.write('package.json', json.dumps(manifest))
        self.write('package-lock.json', json.dumps(lock))
        with patch.object(runner, 'run', return_value=dict(code=1, stdout=json.dumps({
                'sample': {'wanted': '1.0.1', 'latest': '1.0.1'}}), stderr='')):
            scan = self.execute('dependency-bot', mode='scan')
            manifest['description'] = 'changed by user'
            self.write('package.json', json.dumps(manifest))
            with self.assertRaisesRegex(runner.Failure, '失效'):
                self.execute('dependency-bot', mode='apply', planId=scan['candidates'][0]['planId'])

        revision_id = 'a' * 32
        backup = self.root / '.sakura/dependency-bot/revisions' / revision_id
        backup.mkdir(parents=True)
        originals = {name: (self.root / name).read_bytes() for name in ('package.json', 'package-lock.json')}
        after_manifest = b'{"name":"partially-updated"}'
        for name, data in originals.items():
            (backup / name).write_bytes(data)
        (self.root / 'package.json').write_bytes(after_manifest)
        pending = dict(revisionId=revision_id,
                       before={name: runner.bot_digest(data) for name, data in originals.items()},
                       after={'package.json': runner.bot_digest(after_manifest),
                              'package-lock.json': runner.bot_digest(originals['package-lock.json'])})
        self.write('.sakura/dependency-bot/pending.json', json.dumps(pending))
        with self.assertRaisesRegex(runner.Failure, 'recover'):
            self.execute('dependency-bot', mode='status')
        self.assertTrue(self.execute('dependency-bot', mode='recover')['recovered'])
        self.assertEqual((self.root / 'package.json').read_bytes(), originals['package.json'])
        self.assertEqual((self.root / 'package-lock.json').read_bytes(), originals['package-lock.json'])

    # 中文功能：安排该边界情景的输入并执行断言，验证生产辅助流程或受控模型的对应行为。
    # English: Arrange inputs and assertions for this boundary case, verifying the corresponding production-helper or controlled-model behavior.
    # 输入 / Inputs: self。
    # 结果：无显式返回值；效果通过模型状态、断言或异常观察。
    # Result: No explicit return value; effects are observed through model state, assertions or exceptions.
    # 协作入口 / Collaborators: `self.write`, `json.dumps`, `dict`, `patch.object`.
    def test_dependency_bot_does_not_convert_file_dependency_to_registry_package(self):
        self.write('package.json', json.dumps(dict(name='fixture', dependencies={'sample': 'file:vendor/sample'})))
        self.write('package-lock.json', json.dumps(dict(lockfileVersion=3, packages={
            '': dict(dependencies={'sample': 'file:vendor/sample'}),
            'node_modules/sample': dict(version='1.0.0')})))
        with patch.object(runner, 'run', return_value=dict(code=1, stdout=json.dumps({
                'sample': {'wanted': '1.0.0', 'latest': '2.0.0'}}), stderr='')) as command:
            scan = self.execute('dependency-bot', mode='scan', allowMajor=True)
        self.assertEqual(scan['candidates'], [])
        self.assertEqual(scan['skipped'][0]['name'], 'sample')
        self.assertEqual(command.call_count, 1)

    # 中文功能：安排该边界情景的输入并执行断言，验证生产辅助流程或受控模型的对应行为。
    # English: Arrange inputs and assertions for this boundary case, verifying the corresponding production-helper or controlled-model behavior.
    # 输入 / Inputs: self。
    # 结果：无显式返回值；效果通过模型状态、断言或异常观察。
    # Result: No explicit return value; effects are observed through model state, assertions or exceptions.
    # 协作入口 / Collaborators: `dict`, `patch.object`, `self.execute`, `self.assertEqual`.
    def test_environment_lock_verifies_changes_and_rejects_unsafe_packages_before_install(self):
        sample = dict(version=1, system={'ID': 'alpine', 'VERSION_ID': '3.23', 'architecture': 'x86_64', 'manager': 'apk'},
                      packages={'nodejs': '24.1-r0'}, tools={'node': 'v24.1'}, locks={'package-lock.json': 'a' * 64})
        with patch.object(runner, 'environment_snapshot', return_value=sample):
            self.execute('reproducible-env', mode='capture')
            self.assertEqual(self.execute('reproducible-env', mode='verify')['code'], 0)
            changed = dict(sample, locks={'package-lock.json': 'b' * 64})
            with patch.object(runner, 'environment_snapshot', return_value=changed):
                self.assertEqual(self.execute('reproducible-env', mode='verify')['code'], 1)
                with self.assertRaises(runner.Failure), patch.object(runner, 'run') as command:
                    self.execute('reproducible-env', mode='install', installSystem=True)
                command.assert_not_called()
            tampered = dict(sample, packages={'--allow-untrusted': '1'})
            self.write('.sakura/environment.lock.json', json.dumps(tampered))
            with self.assertRaises(runner.Failure), patch.object(runner, 'run') as command:
                self.execute('reproducible-env', mode='install', installSystem=True)
            command.assert_not_called()

    # 中文功能：安排该边界情景的输入并执行断言，验证生产辅助流程或受控模型的对应行为。
    # English: Arrange inputs and assertions for this boundary case, verifying the corresponding production-helper or controlled-model behavior.
    # 输入 / Inputs: self。
    # 结果：无显式返回值；效果通过模型状态、断言或异常观察。
    # Result: No explicit return value; effects are observed through model state, assertions or exceptions.
    # 协作入口 / Collaborators: `patch.object`, `self.assertRaises`, `self.execute`, `command.assert_not_called`.
    def test_runtime_install_validates_family_and_explicit_pin_before_executing(self):
        with patch.object(runner.shutil, 'which', return_value='/sbin/apk'), patch.object(runner, 'run') as command:
            with self.assertRaises(runner.Failure):
                self.execute('runtime-matrix', mode='install', runtime='go', package='curl', version='1')
            with self.assertRaises(runner.Failure):
                self.execute('runtime-matrix', mode='install', runtime='go', package='go')
            with self.assertRaises(runner.Failure):
                self.execute('runtime-matrix', mode='install', runtime='go', package='go', version='$(touch escaped)')
            command.assert_not_called()

    # 中文功能：安排该边界情景的输入并执行断言，验证生产辅助流程或受控模型的对应行为。
    # English: Arrange inputs and assertions for this boundary case, verifying the corresponding production-helper or controlled-model behavior.
    # 输入 / Inputs: self。
    # 结果：无显式返回值；效果通过模型状态、断言或异常观察。
    # Result: No explicit return value; effects are observed through model state, assertions or exceptions.
    # 协作入口 / Collaborators: `self.write`, `json.dumps`, `dict`, `runner.run`.
    @unittest.skipUnless(shutil.which('apk') or shutil.which('dpkg-query'), 'requires a Linux package database')
    def test_actual_environment_lock_and_frozen_dependency_install(self):
        self.write('package.json', json.dumps(dict(name='locked-fixture', version='1.0.0', scripts={'install': 'touch escaped'})))
        runner.run(['npm', 'install', '--package-lock-only', '--ignore-scripts', '--no-audit', '--no-fund'], self.root)
        captured = self.execute('reproducible-env', mode='capture')
        self.assertGreater(captured['packages'], 0)
        lock = self.root / '.sakura/environment.lock.json'
        original = lock.read_bytes()
        with patch.object(runner, 'runtime_versions', return_value={'npm': {'code': 124, 'version': ''}}):
            with self.assertRaisesRegex(runner.Failure, '环境工具版本尚未确认：npm'):
                self.execute('reproducible-env', mode='capture')
        self.assertEqual(lock.read_bytes(), original)
        self.assertEqual(self.execute('reproducible-env', mode='verify')['code'], 0)
        installed = self.execute('reproducible-env', mode='install', installSystem=False, timeout=60)
        self.assertEqual(installed['code'], 0, installed)
        self.assertFalse((self.root / 'escaped').exists())
        self.write('package.json', '{"name":"changed"}')
        self.assertEqual(self.execute('reproducible-env', mode='verify')['code'], 1)

    # 中文功能：安排该边界情景的输入并执行断言，验证生产辅助流程或受控模型的对应行为。
    # English: Arrange inputs and assertions for this boundary case, verifying the corresponding production-helper or controlled-model behavior.
    # 输入 / Inputs: self。
    # 结果：无显式返回值；效果通过模型状态、断言或异常观察。
    # Result: No explicit return value; effects are observed through model state, assertions or exceptions.
    # 协作入口 / Collaborators: `self.write`, `dict`, `self.execute`, `self.assertTrue`.
    def test_build_cache_uses_input_fingerprint_and_verifies_content(self):
        self.write('lock.json', 'v1')
        self.write('dist/output.txt', 'compiled')
        parameters = dict(path='dist', inputs=['lock.json'], namespace='test')
        saved = self.execute('build-cache', mode='save', **parameters)
        self.assertTrue(saved['saved'])
        self.assertTrue(self.execute('build-cache', mode='inspect', **parameters)['hit'])
        self.execute('build-cache', mode='restore', target='restored', **parameters)
        self.assertEqual((self.root / 'restored/output.txt').read_text(), 'compiled')
        self.write('lock.json', 'v2')
        self.assertFalse(self.execute('build-cache', mode='inspect', **parameters)['hit'])
        with self.assertRaises(runner.Failure):
            self.execute('build-cache', mode='restore', target='missing', **parameters)
        self.write('lock.json', 'v1')
        revision = saved['record']['revision']
        self.write('.sakura/directory-history/' + revision + '/files/output.txt', 'tampered')
        with self.assertRaises(runner.Failure):
            self.execute('build-cache', mode='restore', target='tampered', **parameters)
        self.assertFalse((self.root / 'tampered').exists())

    # 中文功能：安排该边界情景的输入并执行断言，验证生产辅助流程或受控模型的对应行为。
    # English: Arrange inputs and assertions for this boundary case, verifying the corresponding production-helper or controlled-model behavior.
    # 输入 / Inputs: self。
    # 结果：无显式返回值；效果通过模型状态、断言或异常观察。
    # Result: No explicit return value; effects are observed through model state, assertions or exceptions.
    # 协作入口 / Collaborators: `self.execute`, `self.assertEqual`, `self.assertRaises`.
    def test_onboarding_tracks_members_independently_and_persists(self):
        added = self.execute('onboarding-checklist', mode='add', title='运行测试', member='Alice')
        step = added['steps'][0]['id']
        self.execute('onboarding-checklist', mode='complete', stepId=step, member='Alice')
        self.assertEqual(self.execute('onboarding-checklist', mode='list', member='Bob')['completed'], 0)
        self.assertEqual(self.execute('onboarding-checklist', mode='list', member='Alice')['completed'], 1)
        self.execute('onboarding-checklist', mode='reopen', stepId=step, member='Alice')
        self.assertEqual(self.execute('onboarding-checklist', mode='list', member='Alice')['completed'], 0)
        with self.assertRaises(runner.Failure):
            self.execute('onboarding-checklist', mode='complete', stepId='missing', member='Alice')

    # 中文功能：安排该边界情景的输入并执行断言，验证生产辅助流程或受控模型的对应行为。
    # English: Arrange inputs and assertions for this boundary case, verifying the corresponding production-helper or controlled-model behavior.
    # 输入 / Inputs: self。
    # 结果：无显式返回值；效果通过模型状态、断言或异常观察。
    # Result: No explicit return value; effects are observed through model state, assertions or exceptions.
    # 协作入口 / Collaborators: `runner.run`, `self.write`, `self.execute`, `self.assertEqual`.
    def test_branch_preview_has_real_worktree_and_rejects_dirty_removal(self):
        runner.run(['git', 'init'], self.root)
        runner.run(['git', 'config', 'user.email', 'test@example.invalid'], self.root)
        runner.run(['git', 'config', 'user.name', 'Test'], self.root)
        self.write('README.md', 'committed')
        runner.run(['git', 'add', 'README.md'], self.root)
        runner.run(['git', 'commit', '-m', 'initial'], self.root)
        created = self.execute('branch-preview', mode='create', ref='HEAD')['preview']
        preview = self.root / created['path']
        self.assertEqual((preview / 'README.md').read_text(), 'committed')
        self.assertEqual(self.execute('branch-preview', mode='list')['previews'][0]['id'], created['id'])
        (preview / 'untracked.txt').write_text('retain this')
        with self.assertRaises(runner.Failure):
            self.execute('branch-preview', mode='remove', previewId=created['id'])
        self.assertTrue(preview.is_dir())
        (preview / 'untracked.txt').unlink()
        self.execute('branch-preview', mode='remove', previewId=created['id'])
        self.assertFalse(preview.exists())

    # 中文功能：安排该边界情景的输入并执行断言，验证生产辅助流程或受控模型的对应行为。
    # English: Arrange inputs and assertions for this boundary case, verifying the corresponding production-helper or controlled-model behavior.
    # 输入 / Inputs: self。
    # 结果：无显式返回值；效果通过模型状态、断言或异常观察。
    # Result: No explicit return value; effects are observed through model state, assertions or exceptions.
    # 协作入口 / Collaborators: `runner.run`, `self.write`, `self.execute`, `Path`.
    def test_worktree_management_creates_branch_opens_and_protects_dirty_content(self):
        runner.run(['git', 'init'], self.root)
        runner.run(['git', 'config', 'user.email', 'test@example.invalid'], self.root)
        runner.run(['git', 'config', 'user.name', 'Test'], self.root)
        self.write('README.md', 'committed')
        runner.run(['git', 'add', 'README.md'], self.root)
        runner.run(['git', 'commit', '-m', 'initial'], self.root)
        created = self.execute('git-worktrees', mode='create', path='.worktrees/topic', ref='HEAD', branch='feature/topic')
        directory = created['directory']
        tree = Path(directory)
        self.assertEqual(runner.run(['git', 'branch', '--show-current'], tree)['stdout'].strip(), 'feature/topic')
        self.assertEqual(len(self.execute('git-worktrees', mode='list')['worktrees']), 2)
        self.assertEqual(self.execute('git-worktrees', mode='open', directory=directory)['directory'], directory)
        (tree / 'README.md').write_text('uncommitted')
        with self.assertRaises(runner.Failure):
            self.execute('git-worktrees', mode='remove', directory=directory)
        self.assertEqual((tree / 'README.md').read_text(), 'uncommitted')
        with self.assertRaises(runner.Failure):
            self.execute('git-worktrees', mode='open', directory=str(self.root.parent))
        with self.assertRaises(runner.Failure):
            self.execute('git-worktrees', mode='remove', directory=str(self.root))
        (tree / 'README.md').write_text('committed')
        self.execute('git-worktrees', mode='remove', directory=directory)
        self.assertFalse(tree.exists())

    # 中文功能：安排该边界情景的输入并执行断言，验证生产辅助流程或受控模型的对应行为。
    # English: Arrange inputs and assertions for this boundary case, verifying the corresponding production-helper or controlled-model behavior.
    # 输入 / Inputs: self。
    # 结果：无显式返回值；效果通过模型状态、断言或异常观察。
    # Result: No explicit return value; effects are observed through model state, assertions or exceptions.
    # 协作入口 / Collaborators: `self.write`, `(self.root / 'src/empty').mkdir`, `self.execute`, `self.assertEqual`.
    def test_directory_snapshot_diff_and_verified_restore(self):
        self.write('src/a.txt', 'before')
        (self.root / 'src/empty').mkdir()
        record = self.execute('directory-history', mode='snapshot', path='src', label='before')
        self.write('src/a.txt', 'after')
        self.write('src/new.txt', 'new')
        diff = self.execute('directory-history', mode='diff', path='src', revision=record['revision'])
        self.assertEqual(diff['changed'], ['a.txt'])
        self.assertEqual(diff['added'], ['new.txt'])
        self.execute('directory-history', mode='restore', path='src', revision=record['revision'], target='restored')
        self.assertEqual((self.root / 'restored/a.txt').read_text(), 'before')
        self.assertTrue((self.root / 'restored/empty').is_dir())
        self.assertEqual((self.root / 'src/a.txt').read_text(), 'after')
        with self.assertRaises(runner.Failure):
            self.execute('directory-history', mode='restore', path='src', revision=record['revision'], target='src')
        backup = self.root / '.sakura/directory-history' / record['revision'] / 'files/a.txt'
        backup.write_text('tampered')
        with self.assertRaises(runner.Failure):
            self.execute('directory-history', mode='restore', path='src', revision=record['revision'], target='bad')
        self.assertFalse((self.root / 'bad').exists())

    # 中文功能：安排该边界情景的输入并执行断言，验证生产辅助流程或受控模型的对应行为。
    # English: Arrange inputs and assertions for this boundary case, verifying the corresponding production-helper or controlled-model behavior.
    # 输入 / Inputs: self。
    # 结果：无显式返回值；效果通过模型状态、断言或异常观察。
    # Result: No explicit return value; effects are observed through model state, assertions or exceptions.
    # 协作入口 / Collaborators: `self.write`, `dict`, `self.execute`, `self.assertEqual`.
    def test_shards_are_deterministic_and_all_failures_survive(self):
        files = ['tests/a.py', 'tests/b.py', 'tests/c.py', 'tests/d.py']
        for file in files:
            self.write(file, '# test')
        p = dict(mode='plan', files=files, shards=3, timeout=10)
        plan = self.execute('test-sharding', **p)
        self.assertEqual(plan, self.execute('test-sharding', **dict(p, files=list(reversed(files)))))
        assigned = [name for shard in plan['shards'] for name in shard['files']]
        self.assertEqual(sorted(assigned), sorted(files))
        result = self.execute('test-sharding', **dict(p, mode='run', argv=[sys.executable, '-c', 'import sys; print(sys.argv[1:]); sys.exit(7)', '{files}']))
        self.assertEqual(result['code'], 1)
        self.assertTrue(all(item['code'] == 7 for item in result['shards'] if not item.get('skipped')))
        with self.assertRaises(runner.Failure):
            self.execute('test-sharding', **dict(p, mode='run', argv=[sys.executable, '--version']))

    # 中文功能：安排该边界情景的输入并执行断言，验证生产辅助流程或受控模型的对应行为。
    # English: Arrange inputs and assertions for this boundary case, verifying the corresponding production-helper or controlled-model behavior.
    # 输入 / Inputs: self。
    # 结果：无显式返回值；效果通过模型状态、断言或异常观察。
    # Result: No explicit return value; effects are observed through model state, assertions or exceptions.
    # 协作入口 / Collaborators: `dict`, `self.execute`, `self.assertEqual`, `result['stdout'].strip`.
    def test_argv_parameters_do_not_execute_shell_syntax(self):
        injection = '$(touch escaped); & echo wrong'
        p = dict(mode='run', argv=[sys.executable, '-c', 'import sys; print(sys.argv[1])', '${VALUE}'],
                 fields=[dict(name='VALUE', label='Value', type='string', required=True)],
                 values=dict(VALUE=injection), timeout=10)
        result = self.execute('command-forms', **p)
        self.assertEqual(result['stdout'].strip(), injection)
        self.assertFalse((self.root / 'escaped').exists())
        with self.assertRaises(runner.Failure):
            self.execute('command-forms', **dict(p, values={}))
        with self.assertRaises(runner.Failure):
            self.execute('command-forms', **dict(p, values=dict(VALUE='x', UNKNOWN='bad')))

    # 中文功能：安排该边界情景的输入并执行断言，验证生产辅助流程或受控模型的对应行为。
    # English: Arrange inputs and assertions for this boundary case, verifying the corresponding production-helper or controlled-model behavior.
    # 输入 / Inputs: self。
    # 结果：无显式返回值；效果通过模型状态、断言或异常观察。
    # Result: No explicit return value; effects are observed through model state, assertions or exceptions.
    # 协作入口 / Collaborators: `self.write`, `self.execute`, `self.assertTrue`, `self.assertEqual`.
    def test_review_thread_reply_resolve_and_persistence(self):
        self.write('file.txt', 'first\nsecond\n')
        item = self.execute('review-comments', mode='comment', path='file.txt', line=2, body='Review', author='A')['thread']
        self.execute('review-comments', mode='reply', threadId=item['id'], body='Fixed', author='B')
        self.execute('review-comments', mode='resolve', threadId=item['id'])
        saved = self.execute('review-comments', mode='list')['threads'][0]
        self.assertTrue(saved['resolved'])
        self.assertEqual(len(saved['comments']), 2)
        with self.assertRaises(runner.Failure):
            self.execute('review-comments', mode='comment', path='file.txt', line=99, body='outside', author='A')

    # 中文功能：安排该边界情景的输入并执行断言，验证生产辅助流程或受控模型的对应行为。
    # English: Arrange inputs and assertions for this boundary case, verifying the corresponding production-helper or controlled-model behavior.
    # 输入 / Inputs: self。
    # 结果：无显式返回值；效果通过模型状态、断言或异常观察。
    # Result: No explicit return value; effects are observed through model state, assertions or exceptions.
    # 协作入口 / Collaborators: `self.write`, `self.execute`, `self.assertEqual`.
    def test_code_index_search_stale_and_exclusions(self):
        self.write('src/a.txt', 'Alpha\nneedle\n')
        self.write('node_modules/ignored.txt', 'needle')
        self.execute('code-search-index', mode='build')
        result = self.execute('code-search-index', mode='search', query='NEEDLE', caseSensitive=False, limit=100)
        self.assertEqual(result['totalMatches'], 1)
        self.assertEqual(result['matches'][0]['line'], 2)
        self.write('src/a.txt', 'changed')
        result = self.execute('code-search-index', mode='search', query='needle', caseSensitive=False, limit=100)
        self.assertEqual(result['stale'], ['src/a.txt'])

    # 中文功能：安排该边界情景的输入并执行断言，验证生产辅助流程或受控模型的对应行为。
    # English: Arrange inputs and assertions for this boundary case, verifying the corresponding production-helper or controlled-model behavior.
    # 输入 / Inputs: self。
    # 结果：无显式返回值；效果通过模型状态、断言或异常观察。
    # Result: No explicit return value; effects are observed through model state, assertions or exceptions.
    # 协作入口 / Collaborators: `self.write`, `self.execute`, `self.assertEqual`.
    def test_disk_analysis_totals_and_types(self):
        self.write('src/a.py', 'abcd')
        self.write('src/b.txt', 'xy')
        result = self.execute('disk-analyzer', path='src', depth=3)
        self.assertEqual(result['totalBytes'], 6)
        self.assertEqual(result['files'], 2)
        self.assertEqual({item['type']: item['bytes'] for item in result['types']}, {'.py': 4, '.txt': 2})

    # 中文功能：安排该边界情景的输入并执行断言，验证生产辅助流程或受控模型的对应行为。
    # English: Arrange inputs and assertions for this boundary case, verifying the corresponding production-helper or controlled-model behavior.
    # 输入 / Inputs: self。
    # 结果：无显式返回值；效果通过模型状态、断言或异常观察。
    # Result: No explicit return value; effects are observed through model state, assertions or exceptions.
    # 协作入口 / Collaborators: `self.write`, `self.execute`, `self.assertEqual`, `self.assertNotIn`.
    def test_pii_reports_locations_without_values(self):
        secret = 'person@example.invalid'
        self.write('data.txt', secret + '\npassword=very-secret-token\n')
        result = self.execute('pii-classification', paths=['data.txt'])
        self.assertEqual({item['type'] for item in result['findings']}, {'email', 'credential'})
        self.assertNotIn(secret, json.dumps(result))
        self.assertNotIn('very-secret-token', json.dumps(result))

    # 中文功能：安排该边界情景的输入并执行断言，验证生产辅助流程或受控模型的对应行为。
    # English: Arrange inputs and assertions for this boundary case, verifying the corresponding production-helper or controlled-model behavior.
    # 输入 / Inputs: self。
    # 结果：无显式返回值；效果通过模型状态、断言或异常观察。
    # Result: No explicit return value; effects are observed through model state, assertions or exceptions.
    # 协作入口 / Collaborators: `subprocess.run`, `str`, `json.dumps`, `dict`.
    def test_public_worker_dispatch_and_exit_code(self):
        result = subprocess.run([sys.executable, str(source)], input=json.dumps(dict(
            directory=str(self.root), operation='capability-command',
            parameters=dict(argv=[sys.executable, '-c', 'raise SystemExit(9)'], timeout=10))),
            text=True, capture_output=True)
        self.assertNotEqual(result.returncode, 0)
        self.assertEqual(json.loads(result.stdout)['code'], 9)

    # 中文功能：安排该边界情景的输入并执行断言，验证生产辅助流程或受控模型的对应行为。
    # English: Arrange inputs and assertions for this boundary case, verifying the corresponding production-helper or controlled-model behavior.
    # 输入 / Inputs: self。
    # 结果：无显式返回值；效果通过模型状态、断言或异常观察。
    # Result: No explicit return value; effects are observed through model state, assertions or exceptions.
    # 状态影响 / State effects: `document['end']`. Follow the actual model assignments / 以模型中的实际赋值为准。
    # 协作入口 / Collaborators: `runner.run`, `self.write`, `self.execute`, `self.assertTrue`.
    @unittest.skipUnless(shutil.which('openssl') and shutil.which('git'), 'Signing requires OpenSSL and Git')
    def test_signed_patch_rejects_wrong_key_and_modified_metadata(self):
        runner.run(['git', 'init', '-b', 'main'], self.root)
        runner.run(['git', 'config', 'user.name', 'Test'], self.root)
        runner.run(['git', 'config', 'user.email', 'test@example.invalid'], self.root)
        self.write('file.txt', 'base')
        runner.run(['git', 'add', 'file.txt'], self.root)
        runner.run(['git', 'commit', '-m', 'base'], self.root)
        self.write('file.txt', 'changed')
        runner.run(['git', 'commit', '-am', 'change'], self.root)
        self.execute('patch-bundle', mode='keygen', target='key.pem', publicKey='key.pub')
        self.execute('patch-bundle', mode='keygen', target='wrong.pem', publicKey='wrong.pub')
        self.execute('patch-bundle', **{'mode': 'create', 'target': 'patch.json', 'from': 'HEAD~1', 'to': 'HEAD', 'privateKey': 'key.pem'})
        self.assertTrue(self.execute('patch-bundle', mode='verify', target='patch.json', publicKey='key.pub')['verified'])
        with self.assertRaises(runner.Failure):
            self.execute('patch-bundle', mode='verify', target='patch.json', publicKey='wrong.pub')
        document = json.loads((self.root / 'patch.json').read_text())
        document['end'] = 'f' * 40
        self.write('patch.json', json.dumps(document))
        with self.assertRaises(runner.Failure):
            self.execute('patch-bundle', mode='verify', target='patch.json', publicKey='key.pub')

    # 中文功能：安排该边界情景的输入并执行断言，验证生产辅助流程或受控模型的对应行为。
    # English: Arrange inputs and assertions for this boundary case, verifying the corresponding production-helper or controlled-model behavior.
    # 输入 / Inputs: self。
    # 结果：无显式返回值；效果通过模型状态、断言或异常观察。
    # Result: No explicit return value; effects are observed through model state, assertions or exceptions.
    # 协作入口 / Collaborators: `runner.run`, `self.write`, `json.dumps`, `self.execute`.
    @unittest.skipIf(os.name == 'nt' or not shutil.which('npm'), 'Linux guest runs the actual npm workflow')
    def test_locked_environment_is_recreated_and_lint_failures_propagate(self):
        runner.run(['git', 'init', '-b', 'main'], self.root)
        runner.run(['git', 'config', 'user.name', 'Test'], self.root)
        runner.run(['git', 'config', 'user.email', 'test@example.invalid'], self.root)
        self.write('package.json', json.dumps({'name': 'capability-test', 'version': '1.0.0', 'scripts': {
            'postinstall': 'node -e "require(\'fs\').writeFileSync(\'installed\',\'yes\')"',
            'lint': 'node -e "process.exit(3)"'}}))
        self.write('package-lock.json', json.dumps({'name': 'capability-test', 'version': '1.0.0', 'lockfileVersion': 3,
                                                  'packages': {'': {'name': 'capability-test', 'version': '1.0.0', 'hasInstallScript': True}}}))
        runner.run(['git', 'add', '.'], self.root)
        runner.run(['git', 'commit', '-m', 'locked source'], self.root)
        result = self.execute('environment-recreate', target='rebuilt', timeout=60)
        self.assertEqual(result['code'], 0)
        self.assertEqual((self.root / 'rebuilt/installed').read_text(), 'yes')
        self.assertFalse((self.root / 'installed').exists())
        lint = self.execute('format-lint', mode='lint', tool='auto', timeout=60)
        self.assertNotEqual(lint['code'], 0)
        with self.assertRaises(runner.Failure):
            self.execute('format-lint', mode='format', tool='auto', timeout=60)

    # 中文功能：安排该边界情景的输入并执行断言，验证生产辅助流程或受控模型的对应行为。
    # English: Arrange inputs and assertions for this boundary case, verifying the corresponding production-helper or controlled-model behavior.
    # 输入 / Inputs: self。
    # 结果：无显式返回值；效果通过模型状态、断言或异常观察。
    # Result: No explicit return value; effects are observed through model state, assertions or exceptions.
    # 协作入口 / Collaborators: `(self.root / 'escape').symlink_to`, `self.assertRaises`, `self.execute`, `unittest.skipIf`.
    @unittest.skipIf(os.name == 'nt', 'Guest validates POSIX symlinks')
    def test_paths_cannot_read_outside_project(self):
        (self.root / 'escape').symlink_to('/etc/passwd')
        with self.assertRaises(runner.Failure):
            self.execute('pii-classification', paths=['escape'])
        with self.assertRaises(runner.Failure):
            self.execute('pii-classification', paths=['../outside'])


if __name__ == '__main__':
    unittest.main()
