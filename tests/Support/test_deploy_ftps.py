"""Isolated deployment tests: fake FTPS only; no network or application database."""

import ftplib
import importlib.util
import io
import json
import os
from pathlib import Path
import posixpath
import ssl
import struct
import tempfile
import unittest
import zlib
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
        with patch.object(deployment.ftplib, 'FTP_TLS', return_value=ftp) as factory, redirect_stdout(io.StringIO()):
            deployment.deploy(self.root, settings)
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

    def test_size_mismatch_is_actionable_and_preserves_the_live_file(self):
        ftp = FakeFTP()
        destination = ftp.root + '/app/Models/Task.php'
        ftp.files[destination] = b'previous working code'
        store = ftp.storbinary

        def corrupt_upload(command, stream):
            store(command, stream)
            ftp.files[ftp.path(command.removeprefix('STOR '))] += b'corrupted'

        ftp.storbinary = corrupt_upload
        with patch.object(ftp, 'size', return_value=999), self.assertRaisesRegex(deployment.UploadVerificationError, r'app/Models/Task.php.*999'):
            deployment.upload_release(ftp, ftp.root, [(self.root / 'app/Models/Task.php', 'app/Models/Task.php')])
        self.assertEqual(ftp.files[destination], b'previous working code')
        self.assertFalse(any('.taskorbit-' in name for name in ftp.files))

    def test_inaccurate_size_is_accepted_only_if_actual_content_hash_matches(self):
        ftp = FakeFTP()
        with patch.object(ftp, 'size', return_value=999), redirect_stdout(io.StringIO()):
            deployment.upload_release(ftp, ftp.root, [(self.root / 'app/Models/Task.php', 'app/Models/Task.php')])
        self.assertEqual(ftp.files[ftp.root + '/app/Models/Task.php'], (self.root / 'app/Models/Task.php').read_bytes())

    def test_png_metadata_changes_preserve_image_but_pixel_and_crc_changes_fail(self):
        def chunk(name, body):
            return struct.pack('>I', len(body)) + name + body + struct.pack('>I', zlib.crc32(name + body))

        signature = b'\x89PNG\r\n\x1a\n'
        header = chunk(b'IHDR', struct.pack('>IIBBBBB', 1, 1, 8, 6, 0, 0, 0))
        pixels = chunk(b'IDAT', zlib.compress(b'\x00\x00\x00\x00\xff'))
        end = chunk(b'IEND', b'')
        original = signature + header + pixels + end
        comment = chunk(b'tEXt', b'Comment\x00' + b'a' * 980)
        transformed = signature + header + comment + pixels + end
        self.assertEqual(deployment.png_image_chunks(original), deployment.png_image_chunks(transformed))
        self.assertTrue(deployment.same_png_image(original, transformed))
        recompressed = signature + header + chunk(b'IDAT', zlib.compress(b'\x00\x00\x00\x00\xff', level=0)) + end
        self.assertNotEqual(original, recompressed)
        self.assertTrue(deployment.same_png_image(original, recompressed))
        added_dpi = signature + header + chunk(b'pHYs', struct.pack('>IIB', 3780, 3780, 1)) + chunk(b'IDAT', zlib.compress(b'\x00\x00\x00\x00\xff', level=0)) + end
        self.assertTrue(deployment.same_png_image(original, added_dpi))
        changed_aspect = signature + header + chunk(b'pHYs', struct.pack('>IIB', 3780, 7560, 1)) + pixels + end
        self.assertFalse(deployment.same_png_image(original, changed_aspect))
        self.assertIsNone(deployment.png_image_chunks(original[:-1] + b'\x00'))
        self.assertIsNone(deployment.png_image_chunks(original + b'extra bytes'))
        changed = signature + header + chunk(b'IDAT', zlib.compress(b'\x00\xff\x00\x00\xff')) + end
        self.assertNotEqual(deployment.png_image_chunks(original), deployment.png_image_chunks(changed))
        self.assertFalse(deployment.same_png_image(original, changed))
        changed_color = signature + header + chunk(b'gAMA', struct.pack('>I', 45455)) + pixels + end
        self.assertNotEqual(deployment.png_image_chunks(original), deployment.png_image_chunks(changed_color))
        self.assertFalse(deployment.same_png_image(original, changed_color))

        source = self.root / 'public/icons/test.png'
        source.parent.mkdir(parents=True)
        source.write_bytes(original)
        ftp = FakeFTP()
        store = ftp.storbinary

        def add_host_metadata(command, stream):
            store(command, stream)
            ftp.files[ftp.path(command.removeprefix('STOR '))] = transformed

        ftp.storbinary = add_host_metadata
        with redirect_stdout(io.StringIO()):
            deployment.upload_release(ftp, ftp.root, [(source, 'public/icons/test.png')])
        self.assertEqual(ftp.files[ftp.root + '/public/icons/test.png'], transformed)

    def test_png_all_row_filters_decode_to_the_same_pixels(self):
        raw = bytes([10, 20, 30, 255, 50, 60, 70, 255, 90, 80, 70, 128, 60, 50, 40, 255])
        header = struct.pack('>IIBBBBB', 2, 2, 8, 6, 0, 0, 0)
        for mode in range(5):
            encoded = bytearray()
            for row in range(2):
                encoded.append(mode)
                for column in range(8):
                    index = row * 8 + column
                    left = raw[index - 4] if column >= 4 else 0
                    above = raw[index - 8] if row else 0
                    upper_left = raw[index - 12] if row and column >= 4 else 0
                    p = left + above - upper_left
                    distances = (abs(p - left), abs(p - above), abs(p - upper_left))
                    paeth = (left, above, upper_left)[distances.index(min(distances))]
                    predictor = (0, left, above, (left + above) // 2, paeth)[mode]
                    encoded.append((raw[index] - predictor) & 255)
            chunks = [(b'IHDR', header), (b'IDAT', zlib.compress(encoded)), (b'IEND', b'')]
            with self.subTest(filter=mode):
                self.assertEqual(deployment.png_pixels(chunks), raw)


if __name__ == '__main__':
    unittest.main()
