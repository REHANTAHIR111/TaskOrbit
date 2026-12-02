"""Deploy TaskOrbit to the existing project-root hosting layout using verified FTPS.

Default is a local dry run. Uploads require --deploy and four environment secrets.
Uses only Python's standard library; never reads .env or contacts the database.
"""

import argparse
import ftplib
import hashlib
import json
import os
from pathlib import Path, PurePosixPath
import posixpath
import re
import ssl
import sys
import uuid


RUNTIME_FOLDERS = (
    'app', 'config', 'routes', 'resources/views', 'resources/lang', 'lang',
    'database/migrations', 'database/deployment',
)
ASSET_FOLDERS = ('public/flags', 'public/icons', 'public/assets', 'public/locales')
RUNTIME_FILES = ('bootstrap/app.php', 'resources/phone-plans.json', 'public/favicon.ico', 'public/manifest.webmanifest')
SECRET_NAMES = ('FTP_SERVER', 'FTP_USERNAME', 'FTP_PASSWORD', 'FTP_SERVER_DIR')


class UploadVerificationError(RuntimeError):
    """Only public repository paths and byte counts; safe for CI logs."""


def safe_relative(path):
    parts = PurePosixPath(path).parts
    if not parts or path.startswith('/') or '..' in parts or '\\' in path or '\r' in path or '\n' in path:
        raise ValueError('Unsafe deployment path.')
    if any(part.startswith('.') for part in parts):
        raise ValueError('Hidden files cannot be deployed.')
    if any(part in ('storage', 'vendor', 'node_modules') for part in parts):
        raise ValueError('Protected runtime directory cannot be deployed.')


def release_files(root):
    """Return local/remote pairs: assets, backend, then both Vite manifests last."""
    root = root.resolve()
    build = root / 'public/build'
    manifest_path = build / 'manifest.json'
    if not manifest_path.is_file():
        raise ValueError('Build missing. Run npm run build before deployment.')
    manifest = json.loads(manifest_path.read_text(encoding='utf-8'))
    for entry in manifest.values():
        for asset in (entry['file'], *entry.get('css', []), *entry.get('assets', [])):
            safe_relative(asset)
            if not (build / asset).is_file():
                raise ValueError('Build manifest references a missing asset.')

    result = []

    def add(source, destination):
        safe_relative(destination)
        if source.is_symlink() or not source.resolve().is_relative_to(root):
            raise ValueError('Deployment source must stay inside the checkout.')
        result.append((source, destination))

    for source in sorted(build.rglob('*')):
        if source.is_file() and source != manifest_path:
            relative = source.relative_to(build).as_posix()
            add(source, 'public/build/' + relative)
            add(source, 'build/' + relative)

    # Stable asset directories are installed before the code that references them.
    for folder in (*ASSET_FOLDERS, *RUNTIME_FOLDERS):
        for source in sorted((root / folder).rglob('*')):
            if source.is_file() and not any(part.startswith('.') for part in source.relative_to(root).parts):
                add(source, source.relative_to(root).as_posix())
                if folder in ('public/assets', 'public/locales'):
                    add(source, source.relative_to(root).as_posix().removeprefix('public/'))
    for relative in RUNTIME_FILES:
        source = root / relative
        if source.is_file():
            add(source, relative)

    add(manifest_path, 'public/build/manifest.json')
    add(manifest_path, 'build/manifest.json')
    # Detect binary image transfer problems before spending minutes on all flags.
    icons = [pair for pair in result if pair[1].startswith('public/icons/') and pair[0].suffix == '.png']
    return icons + [pair for pair in result if pair not in icons]


def settings_from_env():
    missing = [name for name in SECRET_NAMES if not os.environ.get(name)]
    if missing:
        raise ValueError('Add these GitHub Actions repository secrets: ' + ', '.join(missing))
    settings = {name: os.environ[name] for name in SECRET_NAMES}
    host = settings['FTP_SERVER']
    directory = settings['FTP_SERVER_DIR'].strip('/')
    if '/' in host or ':' in host or any(char.isspace() for char in host):
        raise ValueError('FTP_SERVER must be a hostname, without a URL scheme or port.')
    if (not directory or '\\' in directory or any(char.isspace() for char in directory)
            or '..' in PurePosixPath(directory).parts
            or PurePosixPath(directory).name not in ('htdocs', 'public_html')):
        raise ValueError('FTP_SERVER_DIR must name the existing htdocs or public_html project folder.')
    return settings


def validate_remote_root(ftp, directory):
    ftp.cwd(directory)
    root = ftp.pwd()
    # Do not create an unverified target or publish into the account root.
    if PurePosixPath(root).name not in ('htdocs', 'public_html'):
        raise ValueError('FTP did not resolve to the intended hosting project root.')
    ftp.voidcmd('TYPE I')
    if ftp.size('index.php') is None:
        raise ValueError('Hosting entry point was not found in the target directory.')
    for folder in ('app', 'config', 'routes', 'resources', 'public', 'bootstrap', 'storage'):
        ftp.cwd(posixpath.join(root, folder))
    ftp.cwd(root)
    return root


def upload_release(ftp, root, files):
    made = {root}

    def ensure_directory(relative):
        current = root
        for part in PurePosixPath(relative).parts:
            current = posixpath.join(current, part)
            if current in made:
                continue
            try:
                ftp.mkd(current)
            except ftplib.error_perm:
                # A failed MKD is acceptable only if the directory already exists.
                ftp.cwd(current)
                ftp.cwd(root)
            made.add(current)

    for index, (source, relative) in enumerate(files, 1):
        ensure_directory(str(PurePosixPath(relative).parent))
        destination = posixpath.join(root, relative)
        # Preserve extensions (especially .php) so temporary source isn't served as text.
        temporary = posixpath.join(posixpath.dirname(destination), '.taskorbit-' + uuid.uuid4().hex + source.suffix)
        try:
            with source.open('rb') as stream:
                ftp.storbinary('STOR ' + temporary, stream)
            uploaded_size = ftp.size(temporary)
            expected_size = source.stat().st_size
            if uploaded_size != expected_size:
                # Some FTP servers return stale SIZE metadata. Verify actual
                # stored content before accepting it; never ignore corruption.
                remote_digest = hashlib.sha256()
                png_probe = bytearray()
                probe_png = relative.startswith('public/icons/') and source.suffix == '.png' and expected_size < 65536

                def digest_block(block):
                    remote_digest.update(block)
                    if probe_png and len(png_probe) < 65536:
                        png_probe.extend(block[:65536 - len(png_probe)])

                try:
                    ftp.retrbinary('RETR ' + temporary, digest_block)
                except ftplib.all_errors:
                    raise UploadVerificationError(f'Cannot verify upload for {relative}: expected {expected_size} bytes, server reported {uploaded_size}.') from None
                with source.open('rb') as stream:
                    local_digest = hashlib.file_digest(stream, 'sha256')
                if remote_digest.digest() != local_digest.digest():
                    if probe_png:
                        local_bytes = source.read_bytes()
                        mismatch = next((i for i, (left, right) in enumerate(zip(local_bytes, png_probe)) if left != right), min(len(local_bytes), len(png_probe)))
                        print(f'Public PNG diagnostic: retrieved={len(png_probe)}; first_difference={mismatch}; local_header={local_bytes[:16].hex()}; remote_header={png_probe[:16].hex()}; remote_tail={png_probe[-16:].hex()}', flush=True)
                    raise UploadVerificationError(f'Upload content verification failed for {relative}: expected {expected_size} bytes, server reported {uploaded_size}.')
            ftp.rename(temporary, destination)
            if index == 1 or index % 25 == 0 or index == len(files):
                print(f'Uploaded {index}/{len(files)} files.', flush=True)
        except Exception:
            try:
                ftp.delete(temporary)
            except ftplib.all_errors:
                pass
            raise


def clear_generated_caches(ftp, root):
    # Delete only exact generated cache patterns; preserve user uploads and sessions.
    for directory, pattern in (
        ('bootstrap/cache', r'(?:config|routes-v\d+)\.php'),
        ('storage/framework/views', r'[a-f0-9]{40}\.php'),
        ('public', r'hot'),
    ):
        absolute = posixpath.join(root, directory)
        # A listing failure must fail the release, rather than report stale code as live.
        names = [name for name, facts in ftp.mlsd(absolute) if facts.get('type') == 'file']
        for name in names:
            basename = posixpath.basename(name)
            if re.fullmatch(pattern, basename):
                ftp.delete(posixpath.join(absolute, basename))


def deploy(root, settings):
    files = release_files(root)
    with ftplib.FTP_TLS(context=ssl.create_default_context(), timeout=60) as ftp:
        ftp.connect(settings['FTP_SERVER'], 21)
        ftp.login(settings['FTP_USERNAME'], settings['FTP_PASSWORD'])
        ftp.prot_p()  # Both credentials and file contents must use TLS.
        ftp.set_pasv(True)
        remote_root = validate_remote_root(ftp, settings['FTP_SERVER_DIR'])
        print('FTPS authenticated and target project verified. Uploading release.', flush=True)
        upload_release(ftp, remote_root, files)
        clear_generated_caches(ftp, remote_root)
    print(f'Deployed {len(files)} files. Generated Laravel caches cleared.')
    print('Live .env, credentials, vendor, database data, uploads, index.php and .htaccess preserved.')
    print('Database migrations are not executed over FTP. Apply schema changes separately in phpMyAdmin.')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--deploy', action='store_true', help='Upload using GitHub Actions FTP secrets')
    args = parser.parse_args()
    root = Path(__file__).resolve().parents[1]
    if args.deploy:
        deploy(root, settings_from_env())
    else:
        files = release_files(root)
        print(f'Dry run: {len(files)} files ready. No server connection or database changes.')


if __name__ == '__main__':
    try:
        main()
    except (ValueError, UploadVerificationError) as error:
        print(str(error), file=sys.stderr)
        sys.exit(1)
    except Exception as error:
        # FTP/network messages may contain credentials or connection details.
        print(f'Deployment failed ({type(error).__name__}). Check FTP credentials, path and TLS connectivity. No insecure fallback is used.', file=sys.stderr)
        sys.exit(1)
