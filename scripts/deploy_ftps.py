"""Deploy TaskOrbit to the existing project-root hosting layout using verified FTPS.

Default is a local dry run. Uploads require --deploy and five environment secrets.
Uses Python's standard library. Live migrations run on the host with its own .env.
"""

import argparse
from contextlib import ExitStack
import ftplib
import json
import os
from pathlib import Path, PurePosixPath
import posixpath
import re
import ssl
import sys
import uuid
import hashlib
import io
import secrets
import time
import urllib.parse
import urllib.request


RUNTIME_FOLDERS = (
    'app', 'config', 'routes', 'resources/views', 'resources/lang', 'lang',
    'database/migrations', 'database/deployment',
)
ASSET_FOLDERS = ('public/flags', 'public/icons', 'public/assets', 'public/locales')
RUNTIME_FILES = ('bootstrap/app.php', 'resources/phone-plans.json', 'resources/deployment-migrations.json', 'public/favicon.ico', 'public/manifest.webmanifest', 'public/robots.txt', 'public/sitemap.xml', 'public/googleff2574e4c1ccb9bd.html')
SECRET_NAMES = ('FTP_SERVER', 'FTP_USERNAME', 'FTP_PASSWORD', 'FTP_SERVER_DIR')


class UploadVerificationError(RuntimeError):
    """A transfer did not receive a completed-upload acknowledgement."""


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
            if relative in ('public/robots.txt', 'public/sitemap.xml', 'public/googleff2574e4c1ccb9bd.html'):
                add(source, relative.removeprefix('public/'))

    add(manifest_path, 'public/build/manifest.json')
    add(manifest_path, 'build/manifest.json')
    return result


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
    settings['DEPLOY_URL'] = os.environ.get('DEPLOY_URL', '')
    settings['DEPLOY_MIGRATION_MODE'] = os.environ.get('DEPLOY_MIGRATION_MODE', 'request')
    if settings['DEPLOY_MIGRATION_MODE'] not in ('request', 'callback'):
        raise ValueError('DEPLOY_MIGRATION_MODE must be request or callback.')
    if settings['DEPLOY_MIGRATION_MODE'] == 'callback':
        migration_url(settings['DEPLOY_URL'])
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


def upload_release(ftp, root, files, reconnect=None):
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
                ftp.cwd(current)
                ftp.cwd(root)
            made.add(current)

    transient_errors = (ConnectionError, TimeoutError, EOFError, ssl.SSLError, ftplib.error_temp)
    for index, (source, relative) in enumerate(files, 1):
        for attempt in range(4):
            destination = posixpath.join(root, relative)
            temporary = posixpath.join(posixpath.dirname(destination), '.taskorbit-' + uuid.uuid4().hex + source.suffix)
            try:
                ensure_directory(str(PurePosixPath(relative).parent))
                # Open a fresh stream on every attempt: never resume a partial remote file.
                with source.open('rb') as stream:
                    result = ftp.storbinary('STOR ' + temporary, stream)
                if not result.startswith(('226', '250')):
                    raise UploadVerificationError(f'Hosting did not confirm a completed upload for {relative}.')
                ftp.rename(temporary, destination)
                if index == 1 or index % 25 == 0 or index == len(files):
                    print(f'Uploaded {index}/{len(files)} files.', flush=True)
                break
            except Exception as error:
                if reconnect is not None and isinstance(error, transient_errors) and attempt < 3:
                    print(f'FTPS interrupted while uploading {relative}; reconnecting (retry {attempt + 1}/3).', flush=True)
                    time.sleep(2 ** (attempt + 1))
                    ftp = reconnect(ftp)
                    try:
                        ftp.delete(temporary)
                    except ftplib.all_errors:
                        pass
                    continue
                try:
                    ftp.delete(temporary)
                except ftplib.all_errors:
                    pass
                raise
    return ftp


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


# Retired, server-only file from the abandoned token-authentication implementation.
# Keep an exact allowlist; never prune arbitrary historical migrations.
RETIRED_MIGRATIONS = ('2026_12_03_000001_create_personal_access_tokens_table.php',)


def archive_retired_migrations(ftp, remote_root, checkout):
    local = checkout / 'database/migrations'
    if not local.is_dir():
        return
    remote = posixpath.join(remote_root, 'database/migrations')
    files = {posixpath.basename(name) for name, facts in ftp.mlsd(remote) if facts.get('type') == 'file'}
    for name in RETIRED_MIGRATIONS:
        if name not in files or (local / name).exists():
            continue
        archive = posixpath.join(remote_root, 'storage/framework/taskorbit-retired-migrations')
        try:
            ftp.mkd(archive)
        except ftplib.error_perm:
            ftp.cwd(archive)
            ftp.cwd(remote_root)
        destination = posixpath.join(archive, name + '.' + uuid.uuid4().hex + '.disabled')
        ftp.rename(posixpath.join(remote, name), destination)
        print('Archived a known obsolete server migration (backup preserved): ' + name, flush=True)


class MigrationError(RuntimeError):
    """Live migrations were not confirmed; never report this release as successful."""


def migration_url(value):
    parsed = urllib.parse.urlsplit(value or '')
    if (parsed.scheme != 'https' or not parsed.hostname or parsed.username or parsed.password
            or parsed.query or parsed.fragment or any(char.isspace() for char in value)):
        raise ValueError('Set the GitHub Actions DEPLOY_URL secret to the HTTPS website base URL, without credentials, query or fragment.')
    return value.rstrip('/')


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, request, response, code, message, headers, url):
        return None  # Never forward the deployment credential to a redirect target.


def run_live_migrations(ftp, root, base_url):
    base_url = migration_url(base_url)
    token = secrets.token_urlsafe(48)
    release = uuid.uuid4().hex
    name = 'taskorbit-migrate-' + release + '.php'
    runner = Path(__file__).with_name('deploy_migrate.php.template').read_text(encoding='utf-8')
    runner = runner.replace('__RELEASE_ID__', release).replace('__TOKEN_HASH__', hashlib.sha256(token.encode()).hexdigest()).replace('__EXPIRES_AT__', str(int(time.time()) + 600))
    targets = [posixpath.join(root, name), posixpath.join(root, 'public', name)]
    attempted = []
    try:
        for target in targets:
            attempted.append(target)
            result = ftp.storbinary('STOR ' + target, io.BytesIO(runner.encode()))
            if not result.startswith(('226', '250')):
                raise MigrationError('Hosting did not confirm the temporary migration runner upload.')
        request = urllib.request.Request(base_url + '/' + name, data=json.dumps({'token': token}).encode(), headers={'Content-Type': 'application/json', 'Accept': 'application/json'}, method='POST')
        opener = urllib.request.build_opener(NoRedirect(), urllib.request.HTTPSHandler(context=ssl.create_default_context()))
        try:
            with opener.open(request, timeout=240) as response:
                payload = json.loads(response.read(65536))
                if response.status != 200 or payload.get('success') is not True or payload.get('release') != release:
                    raise MigrationError('Live migrations were not confirmed.')
        except MigrationError:
            raise
        except Exception:
            raise MigrationError('Live migration request failed. Check the live Laravel log, DEPLOY_URL and host HTTP restrictions; do not assume the database was migrated.') from None
    finally:
        cleanup_failed = False
        for target in attempted:
            try:
                ftp.delete(target)
            except ftplib.all_errors:
                cleanup_failed = True
        if cleanup_failed:
            raise MigrationError('Could not remove the temporary migration runner. Remove taskorbit-migrate-*.php from the hosting root/public folders and check FTP access.')
    print('Pending Laravel migrations applied successfully on the live host.', flush=True)


def queue_live_migrations(ftp, root):
    release = uuid.uuid4().hex
    destination = posixpath.join(root, 'storage/framework/taskorbit-deployment.json')
    temporary = destination + '.' + release + '.tmp'
    body = json.dumps({'version': 1, 'release': release, 'queued_at': int(time.time())}).encode()
    try:
        result = ftp.storbinary('STOR ' + temporary, io.BytesIO(body))
        if not result.startswith(('226', '250')):
            raise MigrationError('Hosting did not confirm the migration queue upload.')
        ftp.rename(temporary, destination)
    except Exception:
        try:
            ftp.delete(temporary)
        except ftplib.all_errors:
            pass
        raise
    print('::warning::Files deployed; database migrations QUEUED, not yet confirmed. Open the website normally: its next application request applies pending migrations. Result is saved in storage/framework/taskorbit-deployment-result.json.', flush=True)


def retry_finalization(ftp, reconnect, action, label):
    """Recover control-channel resets after the final file upload."""
    transient_errors = (ConnectionError, TimeoutError, EOFError, ssl.SSLError, ftplib.error_temp)
    for attempt in range(4):
        try:
            action(ftp)
            return ftp
        except transient_errors:
            if attempt == 3:
                raise
            print(f'FTPS interrupted while {label}; reconnecting (retry {attempt + 1}/3).', flush=True)
            time.sleep(2 ** (attempt + 1))
            ftp = reconnect(ftp)


def deploy(root, settings):
    files = release_files(root)
    mode = settings.get('DEPLOY_MIGRATION_MODE', 'request')
    if mode not in ('request', 'callback'):
        raise ValueError('DEPLOY_MIGRATION_MODE must be request or callback.')
    base_url = migration_url(settings.get('DEPLOY_URL', '')) if mode == 'callback' else None
    with ExitStack() as connections:
        def connect():
            client = connections.enter_context(ftplib.FTP_TLS(context=ssl.create_default_context(), timeout=60))
            client.connect(settings['FTP_SERVER'], 21)
            client.login(settings['FTP_USERNAME'], settings['FTP_PASSWORD'])
            client.prot_p()  # Never fall back to unencrypted credentials or data.
            client.set_pasv(True)
            return client, validate_remote_root(client, settings['FTP_SERVER_DIR'])

        ftp, remote_root = connect()

        def reconnect(previous):
            previous.close()
            client, resolved_root = connect()
            if resolved_root != remote_root:
                raise ValueError('Reconnected FTP resolved to a different project root.')
            return client

        print('FTPS authenticated and target project verified. Uploading release.', flush=True)
        ftp = upload_release(ftp, remote_root, files, reconnect=reconnect)
        ftp = retry_finalization(ftp, reconnect, lambda client: archive_retired_migrations(client, remote_root, root), 'archiving retired migrations')
        ftp = retry_finalization(ftp, reconnect, lambda client: clear_generated_caches(client, remote_root), 'clearing generated caches')
        if mode == 'callback':
            run_live_migrations(ftp, remote_root, base_url)
        else:
            ftp = retry_finalization(ftp, reconnect, lambda client: queue_live_migrations(client, remote_root), 'queueing live migrations')
    print(f'Deployed {len(files)} files. Generated Laravel caches cleared.')
    print('Live .env, credentials, vendor, database data, uploads, index.php and .htaccess preserved.')
    print('Live migration confirmation received; deployment complete.' if mode == 'callback' else 'File deployment complete. Database update awaits the next normal website request.')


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
    except (ValueError, UploadVerificationError, MigrationError) as error:
        print(str(error), file=sys.stderr)
        sys.exit(1)
    except Exception as error:
        # FTP/network messages may contain credentials or connection details.
        print(f'Deployment failed ({type(error).__name__}). Check FTP credentials, path and TLS connectivity. No insecure fallback is used.', file=sys.stderr)
        sys.exit(1)
