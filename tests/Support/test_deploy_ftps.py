"""Isolated deployment tests: fake FTPS only; no network or application database."""

import ftplib
import importlib.util
import io
import json
import os
from pathlib import Path
import posixpath
import ssl
import shutil
import subprocess
import time
import tempfile
import unittest
from unittest.mock import patch
from contextlib import redirect_stdout


spec = importlib.util.spec_from_file_location('deploy_ftps', Path(__file__).resolve().parents[2] / 'scripts/deploy_ftps.py')
deployment = importlib.util.module_from_spec(spec)
spec.loader.exec_module(deployment)


class FakeFTP:
    def __init__(self):
        self.root = '/site/htdocs'
        self.current = '/'
        self.directories = {'/', '/site', self.root}
        for folder in ('app', 'config', 'routes', 'resources', 'public', 'bootstrap', 'bootstrap/cache', 'storage', 'storage/framework', 'storage/framework/views'):
            self.directories.add(posixpath.join(self.root, folder))
        self.files = {
            self.root + '/index.php': b'host entry point',
            self.root + '/.env': b'private-live-settings',
            self.root + '/.htaccess': b'host rules',
            self.root + '/storage/uploads/photo.png': b'user upload',
            self.root + '/bootstrap/cache/config.php': b'generated',
            self.root + '/bootstrap/cache/routes-v7.php': b'generated',
            self.root + '/bootstrap/cache/services.php': b'preserve dependency discovery',
            self.root + '/storage/framework/views/' + 'a' * 40 + '.php': b'compiled view',
            self.root + '/storage/framework/views/.gitignore': b'preserve',
            self.root + '/public/hot': b'local dev-server pointer',
            self.root + '/public/build/assets/previous.js': b'old cached client',
        }
        self.renamed = []
        self.deleted = []
        self.fail_transfer = False

    def __enter__(self):
        return self

    def __exit__(self, *args):
        pass

    def connect(self, host, port):
        self.port = port

    def login(self, username, password):
        pass

    def prot_p(self):
        self.protected_data = True

    def set_pasv(self, value):
        pass

    def path(self, path):
        return posixpath.normpath(path if path.startswith('/') else posixpath.join(self.current, path))

    def cwd(self, path):
        resolved = self.path(path)
        if resolved not in self.directories:
            raise ftplib.error_perm('550 directory not found')
        self.current = resolved

    def pwd(self):
        return self.current

    def voidcmd(self, command):
        return '200'

    def size(self, path):
        return len(self.files[self.path(path)])

    def mkd(self, path):
        resolved = self.path(path)
        if resolved in self.directories:
            raise ftplib.error_perm('550 directory exists')
        self.directories.add(resolved)

    def storbinary(self, command, stream):
        path = self.path(command.removeprefix('STOR '))
        self.files[path] = stream.read()
        if self.fail_transfer:
            raise OSError('Simulated interrupted connection')
        return '226 Transfer complete'

    def rename(self, source, destination):
        self.files[self.path(destination)] = self.files.pop(self.path(source))
        self.renamed.append(destination)

    def retrbinary(self, command, callback):
        callback(self.files[self.path(command.removeprefix('RETR '))])

    def delete(self, path):
        self.files.pop(self.path(path), None)
        self.deleted.append(path)

    def mlsd(self, path):
        resolved = self.path(path)
        if resolved not in self.directories:
            raise ftplib.error_perm('550 directory not found')
        return [(posixpath.basename(name), {'type': 'file'}) for name in self.files if posixpath.dirname(name) == resolved]


class DeploymentTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        for name, content in {
            'public/build/assets/main.js': 'production JS',
            'public/build/assets/main.css': 'production CSS',
            'app/Models/Task.php': '<?php // model',
            'config/app.php': '<?php // env-based config',
            'routes/web.php': '<?php // routes',
            'resources/views/app.blade.php': '<html>app</html>',
            'resources/phone-plans.json': '{}',
            'public/flags/pk.svg': '<svg/>',
            'public/assets/images/example.svg': '<svg/>',
            'public/locales/en.json': '{}',
            'public/robots.txt': 'User-agent: *',
            'public/sitemap.xml': '<urlset/>',
            'public/googleff2574e4c1ccb9bd.html': 'google-site-verification: googleff2574e4c1ccb9bd.html',
            '.env': 'LOCAL_SECRET=do-not-upload',
            'public/frontend-config.json': '{"base_url":"http://127.0.0.1:8001"}',
            'public/hot': 'http://localhost:5173',
            'storage/logs/laravel.log': 'private log',
            'vendor/autoload.php': 'preserve server dependencies',
            'bootstrap/cache/config.php': 'local config',
            'index.php': 'local entry point',
        }.items():
            path = self.root / name
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_text(content, encoding='utf-8')
        (self.root / 'public/build/manifest.json').write_text(json.dumps({
            'main.tsx': {'file': 'assets/main.js', 'css': ['assets/main.css']},
        }), encoding='utf-8')

    def test_interrupted_upload_reconnects_and_restarts_only_current_file(self):
        ftp = FakeFTP()
        replacement = FakeFTP()
        replacement.files = ftp.files
        replacement.directories = ftp.directories
        source = self.root / 'app/Models/Task.php'
        calls = []

        def interrupted(command, stream):
            ftp.files[ftp.path(command.removeprefix('STOR '))] = stream.read(2)
            raise ConnectionResetError('Interrupted FTPS transfer')

        ftp.storbinary = interrupted

        def reconnect(previous):
            calls.append(previous)
            return replacement

        with patch.object(deployment.time, 'sleep'), redirect_stdout(io.StringIO()):
            result = deployment.upload_release(ftp, ftp.root, [(source, 'app/Models/Task.php')], reconnect=reconnect)
        self.assertIs(result, replacement)
        self.assertEqual(calls, [ftp])
        self.assertEqual(replacement.files[ftp.root + '/app/Models/Task.php'], source.read_bytes())
        self.assertFalse(any('.taskorbit-' in path for path in replacement.files))

    def test_upload_retries_are_bounded(self):
        ftp = FakeFTP()
        source = self.root / 'app/Models/Task.php'
        reconnects = []

        def reconnect(previous):
            reconnects.append(previous)
            return ftp

        with patch.object(ftp, 'storbinary', side_effect=ConnectionResetError('reset')) as upload, patch.object(deployment.time, 'sleep'), redirect_stdout(io.StringIO()), self.assertRaises(ConnectionResetError):
            deployment.upload_release(ftp, ftp.root, [(source, 'app/Models/Task.php')], reconnect=reconnect)
        self.assertEqual(upload.call_count, 4)
        self.assertEqual(len(reconnects), 3)
        self.assertEqual(ftp.renamed, [])

    def test_finalization_reconnects_after_upload_control_channel_reset(self):
        ftp = FakeFTP()
        replacement = FakeFTP()
        attempts = []

        def clear(client):
            attempts.append(client)
            if client is ftp:
                raise ConnectionResetError('control channel reset')
            deployment.clear_generated_caches(client, client.root)

        with patch.object(deployment.time, 'sleep'), redirect_stdout(io.StringIO()):
            result = deployment.retry_finalization(ftp, lambda previous: replacement, clear, 'clearing generated caches')
        self.assertIs(result, replacement)
        self.assertEqual(attempts, [ftp, replacement])
        self.assertNotIn(replacement.root + '/bootstrap/cache/config.php', replacement.files)

    def test_permission_failure_is_not_retried(self):
        ftp = FakeFTP()
        reconnects = []
        with patch.object(ftp, 'storbinary', side_effect=ftplib.error_perm('550 Permission denied')), self.assertRaises(ftplib.error_perm):
            deployment.upload_release(ftp, ftp.root, [(self.root / 'app/Models/Task.php', 'app/Models/Task.php')], reconnect=lambda previous: reconnects.append(previous))
        self.assertEqual(reconnects, [])

    def test_allowlist_excludes_local_secrets_and_keeps_manifest_last(self):
        files = deployment.release_files(self.root)
        destinations = [relative for _, relative in files]
        self.assertEqual(destinations[-2:], ['public/build/manifest.json', 'build/manifest.json'])
        for excluded in ('.env', 'public/frontend-config.json', 'public/hot', 'storage/logs/laravel.log', 'vendor/autoload.php', 'bootstrap/cache/config.php', 'index.php'):
            self.assertNotIn(excluded, destinations)
        self.assertIn('public/flags/pk.svg', destinations)
        self.assertIn('app/Models/Task.php', destinations)
        self.assertIn('build/assets/main.js', destinations)
        self.assertIn('public/assets/images/example.svg', destinations)
        self.assertIn('assets/images/example.svg', destinations)
        self.assertIn('locales/en.json', destinations)
        self.assertIn('public/googleff2574e4c1ccb9bd.html', destinations)
        self.assertIn('googleff2574e4c1ccb9bd.html', destinations)
        self.assertIn('robots.txt', destinations)
        self.assertIn('public/sitemap.xml', destinations)
        self.assertIn('sitemap.xml', destinations)
        self.assertLess(destinations.index('public/build/assets/main.js'), destinations.index('app/Models/Task.php'))

    def test_missing_asset_aborts_before_connecting(self):
        (self.root / 'public/build/assets/main.js').unlink()
        with self.assertRaises(ValueError):
            deployment.release_files(self.root)

    def test_unsafe_paths_rejected(self):
        for name in ('../.env', '/.env', 'config/.env', 'storage/sessions/key', 'app\\secret.php', 'app/file\n.php'):
            with self.subTest(name=name), self.assertRaises(ValueError):
                deployment.safe_relative(name)

    def test_secret_settings_and_remote_root_are_validated(self):
        with patch.dict(os.environ, {}, clear=True), self.assertRaisesRegex(ValueError, 'GitHub Actions repository secrets'):
            deployment.settings_from_env()
        settings = dict(zip(deployment.SECRET_NAMES, ('ftpupload.net', 'username', 'password', '/site/htdocs/')))
        settings['DEPLOY_URL'] = 'https://taskorbit.example.test'
        settings['DEPLOY_MIGRATION_MODE'] = 'callback'
        with patch.dict(os.environ, settings, clear=True):
            self.assertEqual(deployment.settings_from_env(), settings)
        for root in ('/', '../htdocs', '/site', 'htdocs/../../htdocs'):
            with patch.dict(os.environ, {**settings, 'FTP_SERVER_DIR': root}, clear=True), self.assertRaises(ValueError):
                deployment.settings_from_env()
        with self.assertRaises(ValueError):
            deployment.validate_remote_root(FakeFTP(), '/')

    def test_encrypted_deployment_preserves_live_data_and_clears_only_generated_caches(self):
        ftp = FakeFTP()
        settings = dict(zip(deployment.SECRET_NAMES, ('ftpupload.net', 'username', 'password', '/site/htdocs')))
        settings['DEPLOY_URL'] = 'https://taskorbit.example.test'
        settings['DEPLOY_MIGRATION_MODE'] = 'callback'
        with patch.object(deployment.ftplib, 'FTP_TLS', return_value=ftp) as factory, patch.object(deployment, 'run_live_migrations') as migrate, redirect_stdout(io.StringIO()):
            deployment.deploy(self.root, settings)
        migrate.assert_called_once_with(ftp, ftp.root, settings['DEPLOY_URL'])
        context = factory.call_args.kwargs['context']
        self.assertTrue(context.check_hostname)
        self.assertEqual(context.verify_mode, ssl.CERT_REQUIRED)
        self.assertTrue(ftp.protected_data)
        self.assertEqual(ftp.port, 21)
        self.assertEqual(ftp.files[ftp.root + '/.env'], b'private-live-settings')
        self.assertEqual(ftp.files[ftp.root + '/index.php'], b'host entry point')
        self.assertIn(ftp.root + '/storage/uploads/photo.png', ftp.files)
        self.assertIn(ftp.root + '/bootstrap/cache/services.php', ftp.files)
        self.assertIn(ftp.root + '/public/build/assets/previous.js', ftp.files)
        self.assertNotIn(ftp.root + '/bootstrap/cache/config.php', ftp.files)
        self.assertNotIn(ftp.root + '/bootstrap/cache/routes-v7.php', ftp.files)
        self.assertNotIn(ftp.root + '/public/hot', ftp.files)
        self.assertFalse(any('.taskorbit-' in name for name in ftp.files))
        self.assertEqual(ftp.renamed[-2:], [ftp.root + '/public/build/manifest.json', ftp.root + '/build/manifest.json'])

    def test_interrupted_upload_keeps_live_file_and_cleans_its_temporary_file(self):
        ftp = FakeFTP()
        ftp.fail_transfer = True
        destination = ftp.root + '/app/Models/Task.php'
        ftp.files[destination] = b'previous working code'
        with self.assertRaises(OSError):
            deployment.upload_release(ftp, ftp.root, [(self.root / 'app/Models/Task.php', 'app/Models/Task.php')])
        self.assertEqual(ftp.files[destination], b'previous working code')
        self.assertFalse(any('.taskorbit-' in name for name in ftp.files))
        self.assertIn(ftp.root + '/bootstrap/cache/config.php', ftp.files)

    def test_host_processed_images_do_not_block_a_completed_transfer(self):
        ftp = FakeFTP()
        source = self.root / 'public/icons/test.png'
        source.parent.mkdir(parents=True)
        source.write_bytes(b'original image')
        store = ftp.storbinary

        def process_image(command, stream):
            result = store(command, stream)
            ftp.files[ftp.path(command.removeprefix('STOR '))] += b'hosting metadata'
            return result

        ftp.storbinary = process_image
        with redirect_stdout(io.StringIO()):
            deployment.upload_release(ftp, ftp.root, [(source, 'public/icons/test.png')])
        self.assertEqual(ftp.files[ftp.root + '/public/icons/test.png'], b'original imagehosting metadata')

    def test_unfinished_transfer_keeps_previous_live_file(self):
        ftp = FakeFTP()
        destination = ftp.root + '/app/Models/Task.php'
        ftp.files[destination] = b'previous working code'
        with patch.object(ftp, 'storbinary', return_value='150 Transfer starting'), self.assertRaises(deployment.UploadVerificationError):
            deployment.upload_release(ftp, ftp.root, [(self.root / 'app/Models/Task.php', 'app/Models/Task.php')])
        self.assertEqual(ftp.files[destination], b'previous working code')


if __name__ == '__main__':
    unittest.main()


class FakeMigrationResponse:
    status = 200

    def __init__(self, payload):
        self.payload = payload

    def __enter__(self):
        return self

    def __exit__(self, *args):
        pass

    def read(self, limit):
        return self.payload


class MigrationTests(unittest.TestCase):
    def test_migration_failure_prevents_successful_deployment(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            (root / 'public/build/assets').mkdir(parents=True)
            (root / 'public/build/assets/main.js').write_text('asset', encoding='utf-8')
            (root / 'public/build/manifest.json').write_text(json.dumps({'main': {'file': 'assets/main.js'}}), encoding='utf-8')
            settings = dict(zip(deployment.SECRET_NAMES, ('ftpupload.net', 'username', 'password', '/site/htdocs')))
            settings['DEPLOY_URL'] = 'https://site.test'
            settings['DEPLOY_MIGRATION_MODE'] = 'callback'
            output = io.StringIO()
            with patch.object(deployment.ftplib, 'FTP_TLS', return_value=FakeFTP()), patch.object(deployment, 'run_live_migrations', side_effect=deployment.MigrationError('Migration failed')), redirect_stdout(output):
                with self.assertRaises(deployment.MigrationError):
                    deployment.deploy(root, settings)
            self.assertNotIn('deployment complete', output.getvalue())

    def test_request_mode_queues_without_any_http_callback(self):
        ftp = FakeFTP()
        output = io.StringIO()
        with patch.object(deployment.urllib.request, 'build_opener') as opener, redirect_stdout(output):
            deployment.queue_live_migrations(ftp, ftp.root)
        opener.assert_not_called()
        marker = json.loads(ftp.files[ftp.root + '/storage/framework/taskorbit-deployment.json'])
        self.assertEqual(marker['version'], 1)
        self.assertRegex(marker['release'], r'^[a-f0-9]{32}$')
        self.assertIn('not yet confirmed', output.getvalue())
        self.assertFalse(any('taskorbit-migrate-' in name for name in ftp.files))

    def test_only_known_absent_obsolete_migration_is_archived(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory); (root / 'database/migrations').mkdir(parents=True)
            ftp = FakeFTP(); remote = ftp.root + '/database/migrations'
            ftp.directories.update({ftp.root + '/database', remote})
            name = deployment.RETIRED_MIGRATIONS[0]
            ftp.files[remote + '/' + name] = b'original broken PHP preserved'
            ftp.files[remote + '/unrelated_historical.php'] = b'keep historical migration'
            with redirect_stdout(io.StringIO()):
                deployment.archive_retired_migrations(ftp, ftp.root, root)
            self.assertNotIn(remote + '/' + name, ftp.files)
            backups = [data for path, data in ftp.files.items() if 'taskorbit-retired-migrations/' in path]
            self.assertEqual(backups, [b'original broken PHP preserved'])
            self.assertIn(remote + '/unrelated_historical.php', ftp.files)
            (root / 'database/migrations' / name).write_text('<?php // now canonical', encoding='utf-8')
            ftp.files[remote + '/' + name] = b'canonical'
            deployment.archive_retired_migrations(ftp, ftp.root, root)
            self.assertIn(remote + '/' + name, ftp.files)

    def test_versioned_migration_contracts_match_sources(self):
        root = Path(deployment.__file__).resolve().parents[1]
        contracts = json.loads((root / 'resources/deployment-migrations.json').read_text(encoding='utf-8'))
        for name, contract in contracts.items():
            source = (root / 'database/migrations' / (name + '.php')).read_bytes().replace(b'\r\n', b'\n')
            self.assertEqual(deployment.hashlib.sha256(source).hexdigest(), contract['sha256'], 'Regenerate migration contracts after reviewing canonical source changes: ' + name)

    def test_https_origin_validation(self):
        for url in ('', 'http://site.test', 'https://user:pass@site.test', 'https://site.test/?token=x', 'https://site.test/#x'):
            with self.subTest(url=url), self.assertRaises(ValueError):
                deployment.migration_url(url)
        self.assertEqual(deployment.migration_url('https://site.test/app/'), 'https://site.test/app')

    def test_success_uses_token_hash_and_removes_both_runners(self):
        ftp = FakeFTP()
        class Opener:
            def open(self, request, timeout):
                self.request = request
                release = request.full_url.rsplit('/', 1)[1].removeprefix('taskorbit-migrate-').removesuffix('.php')
                token = json.loads(request.data)['token']
                assert request.method == 'POST'
                for name, content in ftp.files.items():
                    if 'taskorbit-migrate-' in name:
                        assert token.encode() not in content
                        assert deployment.hashlib.sha256(token.encode()).hexdigest().encode() in content
                        assert b"$kernel->call('taskorbit:deploy-migrate', []" in content
                        assert b'migrate:fresh' not in content
                return FakeMigrationResponse(json.dumps({'success': True, 'release': release}).encode())
        with patch.object(deployment.urllib.request, 'build_opener', return_value=Opener()), redirect_stdout(io.StringIO()):
            deployment.run_live_migrations(ftp, ftp.root, 'https://site.test')
        self.assertEqual(len([name for name in ftp.deleted if 'taskorbit-migrate-' in name]), 2)
        self.assertFalse(any('taskorbit-migrate-' in name for name in ftp.files))

    def test_html_challenge_or_wrong_release_fails_and_cleans_up(self):
        for payload in (b'<html>Enable JavaScript</html>', b'{"success":true,"release":"wrong"}', b'{"success":false}'):
            ftp = FakeFTP()
            class Opener:
                def open(self, request, timeout):
                    return FakeMigrationResponse(payload)
            with patch.object(deployment.urllib.request, 'build_opener', return_value=Opener()), self.assertRaises(deployment.MigrationError):
                deployment.run_live_migrations(ftp, ftp.root, 'https://site.test')
            self.assertFalse(any('taskorbit-migrate-' in name for name in ftp.files))

    def test_upload_failure_still_removes_partial_runners(self):
        ftp = FakeFTP(); ftp.fail_transfer = True
        with self.assertRaises(OSError):
            deployment.run_live_migrations(ftp, ftp.root, 'https://site.test')
        self.assertFalse(any('taskorbit-migrate-' in name for name in ftp.files))

    def test_redirects_never_forward_deployment_token(self):
        self.assertIsNone(deployment.NoRedirect().redirect_request(None, None, 302, '', {}, 'https://elsewhere.test'))


@unittest.skipUnless(shutil.which('php'), 'PHP CLI unavailable')
class MigrationRunnerTests(unittest.TestCase):
    def run_runner(self, authorized=True, expired=False, command_exit=0):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            for folder in ('public', 'vendor', 'bootstrap', 'storage/framework'):
                (root / folder).mkdir(parents=True, exist_ok=True)
            (root / 'vendor/autoload.php').write_text('<?php', encoding='utf-8')
            (root / 'bootstrap/app.php').write_text("<?php return new class { function make($class) { return new class { function bootstrap() {} function call($command, $args) { file_put_contents(__DIR__.'/../called.json', json_encode([$command, $args])); return " + str(command_exit) + "; } }; } };", encoding='utf-8')
            token = 'isolated-test-token'
            template = Path(deployment.__file__).with_name('deploy_migrate.php.template').read_text(encoding='utf-8')
            template = template.replace('__RELEASE_ID__', 'test-release').replace('__TOKEN_HASH__', deployment.hashlib.sha256(token.encode()).hexdigest()).replace('__EXPIRES_AT__', str(int(time.time()) + (-60 if expired else 600)))
            (root / 'public/runner.php').write_text(template, encoding='utf-8')
            payload = json.dumps({'token': token if authorized else 'wrong'})
            harness = """<?php
class TestInput {
    public $context; private $offset = 0;
    function stream_open($path, $mode, $options, &$opened) { return true; }
    function stream_read($length) { $data = substr(INPUT, $this->offset, $length); $this->offset += strlen($data); return $data; }
    function stream_eof() { return $this->offset >= strlen(INPUT); }
    function stream_stat() { return []; }
}
""" + 'define("INPUT", ' + json.dumps(payload) + ');' + "stream_wrapper_unregister('php'); stream_wrapper_register('php', TestInput::class); $_SERVER['REQUEST_METHOD'] = 'POST'; require __DIR__.'/public/runner.php';"
            (root / 'harness.php').write_text(harness, encoding='utf-8')
            result = subprocess.run(['php', str(root / 'harness.php')], capture_output=True, text=True, timeout=15, check=True)
            reply = json.loads(result.stdout)
            marker = root / 'called.json'
            return reply, json.loads(marker.read_text()) if marker.exists() else None

    def test_authorized_runner_executes_only_pending_migrate_command(self):
        reply, command = self.run_runner()
        self.assertTrue(reply['success'])
        self.assertEqual(command, ['taskorbit:deploy-migrate', []])

    def test_bad_token_and_expiry_never_boot_migrations(self):
        for options in ({'authorized': False}, {'expired': True}):
            reply, command = self.run_runner(**options)
            self.assertFalse(reply['success'])
            self.assertIsNone(command)

    def test_nonzero_artisan_status_cannot_report_success(self):
        reply, command = self.run_runner(command_exit=1)
        self.assertFalse(reply['success'])
        self.assertIsNotNone(command)
