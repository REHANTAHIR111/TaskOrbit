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
import struct
import sys
import uuid
import zlib


RUNTIME_FOLDERS = (
    'app', 'config', 'routes', 'resources/views', 'resources/lang', 'lang',
    'database/migrations', 'database/deployment',
)
ASSET_FOLDERS = ('public/flags', 'public/icons', 'public/assets', 'public/locales')
RUNTIME_FILES = ('bootstrap/app.php', 'resources/phone-plans.json', 'public/favicon.ico', 'public/manifest.webmanifest')
SECRET_NAMES = ('FTP_SERVER', 'FTP_USERNAME', 'FTP_PASSWORD', 'FTP_SERVER_DIR')


class UploadVerificationError(RuntimeError):
    """Only public repository paths and byte counts; safe for CI logs."""


def png_image_chunks(data):
    """Validate PNG CRCs and omit only non-rendering comments/timestamps.

    Color, orientation, animation and pixel chunks remain part of the comparison.
    A hosting image processor may add comments without changing the image.
    """
    if not data.startswith(b'\x89PNG\r\n\x1a\n'):
        return None
    offset = 8
    chunks = []
    while offset + 12 <= len(data):
        size = struct.unpack('>I', data[offset:offset + 4])[0]
        end = offset + 12 + size
        if end > len(data):
            return None
        name = bytes(data[offset + 4:offset + 8])
        body = bytes(data[offset + 8:offset + 8 + size])
        crc = struct.unpack('>I', data[offset + 8 + size:end])[0]
        if not re.fullmatch(b'[A-Za-z]{4}', name) or zlib.crc32(name + body) != crc:
            return None
        if name not in (b'tEXt', b'zTXt', b'iTXt', b'tIME'):
            chunks.append((name, body))
        offset = end
        if name == b'IEND':
            if size != 0 or offset != len(data) or not chunks or chunks[0][0] != b'IHDR' or not any(chunk[0] == b'IDAT' for chunk in chunks):
                return None
            return chunks
    return None


def png_pixels(chunks):
    """Decode bounded, non-interlaced 8-bit PNG rows for transfer verification."""
    if not chunks or len(chunks[0][1]) != 13:
        return None
    width, height, depth, color, compression, filtering, interlace = struct.unpack('>IIBBBBB', chunks[0][1])
    channels = {0: 1, 2: 3, 3: 1, 4: 2, 6: 4}.get(color)
    if not channels or depth != 8 or compression or filtering or interlace or not width or not height or width * height > 4194304:
        return None
    stride = width * channels
    expected = (stride + 1) * height
    decoder = zlib.decompressobj()
    try:
        rows = decoder.decompress(b''.join(body for name, body in chunks if name == b'IDAT'), expected + 1)
    except zlib.error:
        return None
    if len(rows) != expected or not decoder.eof or decoder.unused_data or decoder.unconsumed_tail:
        return None
    pixels = bytearray()
    previous = bytearray(stride)
    for row_start in range(0, expected, stride + 1):
        mode = rows[row_start]
        if mode > 4:
            return None
        row = bytearray(rows[row_start + 1:row_start + 1 + stride])
        for column in range(stride):
            left = row[column - channels] if column >= channels else 0
            above = previous[column]
            upper_left = previous[column - channels] if column >= channels else 0
            if mode == 1:
                predictor = left
            elif mode == 2:
                predictor = above
            elif mode == 3:
                predictor = (left + above) // 2
            elif mode == 4:
                p = left + above - upper_left
                distances = (abs(p - left), abs(p - above), abs(p - upper_left))
                predictor = (left, above, upper_left)[distances.index(min(distances))]
            else:
                predictor = 0
            row[column] = (row[column] + predictor) & 255
        pixels.extend(row)
        previous = row
    return bytes(pixels)


def same_png_image(original, uploaded):
    left = png_image_chunks(original)
    right = png_image_chunks(uploaded)
    if left is None or right is None:
        return False
    if left == right:
        return True
    if not any(name == b'pHYs' for name, _ in left):
        # Hosts often add DPI metadata while re-encoding. A new square-pixel
        # density does not change this web asset's pixels, dimensions or aspect.
        densities = [body for name, body in right if name == b'pHYs']
        if len(densities) > 1:
            return False
        if densities:
            if len(densities[0]) != 9:
                return False
            horizontal, vertical, unit = struct.unpack('>IIB', densities[0])
            if horizontal == 0 or horizontal != vertical or unit not in (0, 1):
                return False
            right = [(name, body) for name, body in right if name != b'pHYs']
    # A PNG optimizer may recompress or refilter IDAT without changing pixels.
    # Dimensions, palette, color profile, orientation and animation must still match.
    if [(name, body) for name, body in left if name != b'IDAT'] != [(name, body) for name, body in right if name != b'IDAT']:
        return False
    original_pixels = png_pixels(left)
    return original_pixels is not None and original_pixels == png_pixels(right)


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
    images = [pair for pair in result if pair[0].suffix.lower() == '.png']
    return images + [pair for pair in result if pair not in images]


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
                probe_png = source.suffix.lower() == '.png' and relative.startswith(('public/', 'assets/'))
                probe_limit = expected_size + 65536

                def digest_block(block):
                    remote_digest.update(block)
                    if probe_png and len(png_probe) < probe_limit:
                        png_probe.extend(block[:probe_limit - len(png_probe)])

                try:
                    ftp.retrbinary('RETR ' + temporary, digest_block)
                except ftplib.all_errors:
                    raise UploadVerificationError(f'Cannot verify upload for {relative}: expected {expected_size} bytes, server reported {uploaded_size}.') from None
                with source.open('rb') as stream:
                    local_digest = hashlib.file_digest(stream, 'sha256')
                if remote_digest.digest() != local_digest.digest():
                    if probe_png:
                        local_bytes = source.read_bytes()
                        if same_png_image(local_bytes, bytes(png_probe)):
                            print(f'Verified identical PNG pixels and rendering settings for {relative}; hosting changed PNG encoding or comment metadata.', flush=True)
                        else:
                            print('PNG chunk diagnostic: original=' + str([(n.decode('ascii'), len(b)) for n, b in (png_image_chunks(local_bytes) or [])]) + '; uploaded=' + str([(n.decode('ascii'), len(b)) for n, b in (png_image_chunks(bytes(png_probe)) or [])]), flush=True)
                            raise UploadVerificationError(f'PNG image data or CRC changed for {relative}: expected {expected_size} bytes, server reported {uploaded_size}.')
                    else:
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
