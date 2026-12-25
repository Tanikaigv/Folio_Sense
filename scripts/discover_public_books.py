"""Manually discover Gutenberg metadata; never writes to MongoDB."""
import argparse
import csv
import codecs
from datetime import datetime, timezone
import hashlib
import json
import os
import re
import subprocess
import sys
import tarfile
import tempfile
import time
import xml.etree.ElementTree as ET
from pathlib import Path
from urllib.parse import urlsplit

ROOT = Path(__file__).resolve().parent.parent
SELECTION = ROOT / 'research' / 'public-books' / 'gutenberg-candidates.json'
CSV_URL = 'https://gutenberg.pglaf.org/cache/epub/feeds/pg_catalog.csv'
RDF_URL = 'https://gutenberg.pglaf.org/cache/epub/feeds/rdf-files.tar.bz2'
MIRROR = 'https://gutenberg.pglaf.org'
NS = {
    'd': 'http://purl.org/dc/terms/',
    'p': 'http://www.gutenberg.org/2009/pgterms/',
    'r': 'http://www.w3.org/1999/02/22-rdf-syntax-ns#',
}
REQUIRED_COLUMNS = {
    'Text#', 'Type', 'Issued', 'Title', 'Language', 'Authors',
    'Subjects', 'LoCC', 'Bookshelves',
}
CATEGORIES = ('technology', 'history', 'finance-economics', 'personal-development', 'science')
EXCLUDE = re.compile(
    r'--\s*(?:juvenile )?fiction|category:\s*(?:novels|short stories|science-fiction|poetry|plays/films)',
    re.I,
)


def categories_for(row):
    """Conservative subject matching: results remain candidates for human review."""
    subjects = row['Subjects'].lower()
    shelves = row['Bookshelves'].lower()
    if EXCLUDE.search(subjects + '; ' + shelves):
        return []
    matches = []
    if 'category: engineering & technology' in shelves:
        matches.append('technology')
    if 'category: history -' in shelves and 'history' in subjects:
        matches.append('history')
    if 'category: economics' in shelves or 'category: business/management' in shelves:
        matches.append('finance-economics')
    headings = [heading.strip() for heading in subjects.split(';')]
    personal_topic = re.compile(
        r'^(?:conduct of life|self[- ]help|self[- ]culture|self[- ]control|'
        r'time management|personal efficiency|success(?: --|$))'
    )
    if any(personal_topic.match(heading) for heading in headings):
        matches.append('personal-development')
    if re.search(r'category: science - (?:physics|chemistry|biology|earth)', shelves):
        matches.append('science')
    return matches


def curl_download(url, output):
    subprocess.run([
        'curl', '--fail', '--location', '--silent', '--show-error',
        '--proto', '=https', '--proto-redir', '=https', '--max-time', '600',
        '--user-agent', 'FolioSense educational catalog discovery',
        '--output', str(output), url,
    ], check=True)


def check_file(url, output, is_cover):
    """Use the official mirror only. Limit text to a sample, never save complete books."""
    parsed = urlsplit(url)
    if parsed.scheme != 'https' or parsed.hostname != 'gutenberg.pglaf.org':
        return None
    command = [
        'curl', '--fail', '--location', '--silent', '--show-error',
        '--proto', '=https', '--proto-redir', '=https', '--max-time', '15',
        '--user-agent', 'FolioSense educational catalog discovery',
    ]
    if is_cover:
        command.extend(['--head', '--output', os.devnull])
    else:
        command.extend(['--range', '0-8191', '--max-filesize', '8192', '--output', str(output)])
    command.extend(['--write-out', '%{http_code} %{content_type}', url])
    start = time.monotonic()
    result = subprocess.run(command, capture_output=True, text=True)
    time.sleep(max(0, 1 - (time.monotonic() - start)))
    parts = result.stdout.strip().split(maxsplit=1)
    if result.returncode != 0 or len(parts) != 2:
        return None
    status, content_type = parts
    if is_cover:
        if status == '200' and content_type.lower().startswith('image/'):
            return {'http_status': status, 'content_type': content_type}
        return None
    if status not in ('200', '206') or not content_type.lower().startswith('text/plain'):
        return None
    try:
        decoder = codecs.getincrementaldecoder('utf-8-sig')(errors='strict')
        sample = decoder.decode(output.read_bytes(), final=False)
    except UnicodeDecodeError:
        return None
    if not sample.strip() or not any(character.isalpha() for character in sample):
        return None
    return {
        'http_status': status,
        'content_type': content_type,
        'method': 'utf8_prefix_sample',
        'sample_bytes': output.stat().st_size,
    }


def parse_rdf(archive_path, candidates):
    results = {}
    with tarfile.open(archive_path, 'r|bz2') as archive:
        for item in archive:
            match = re.search(r'/pg(\d+)\.rdf$', item.name)
            if not match or match.group(1) not in candidates or not item.isfile() or item.size > 500000:
                continue
            try:
                root = ET.parse(archive.extractfile(item)).getroot()
                book = root.find('.//p:ebook', NS)
                if book is None:
                    continue
                rights = book.findtext('d:rights', default='', namespaces=NS).strip()
                if rights.lower() != 'public domain in the usa.':
                    continue
                urls = [
                    node.get('{' + NS['r'] + '}about', '')
                    for node in book.findall('.//p:file', NS)
                ]
                cover = next((url for url in urls if re.search(r'cover\.medium\.jpg$', url, re.I)), None)
                has_text = any(re.search(r'\.txt(?:\.utf-?8)?$', url, re.I) for url in urls)
                if cover and has_text:
                    downloads = book.findtext('p:downloads', default='0', namespaces=NS)
                    results[match.group(1)] = {
                        'cover': cover,
                        'rights': rights,
                        'downloads': int(downloads) if downloads.isdigit() else 0,
                    }
            except (ET.ParseError, ValueError):
                continue
    return results


def split_values(value):
    return [part.strip() for part in value.split(';') if part.strip()]


def main():
    parser = argparse.ArgumentParser(
        description='Append Gutenberg candidates to the local selection without writing to MongoDB.'
    )
    parser.add_argument(
        '--limit-per-category', type=int, default=5,
        help='Maximum new books per category (1-50; default 5).',
    )
    parser.add_argument(
        '--max-checks', type=int, default=100,
        help='Maximum candidate cover/text checks per run (1-1000; default 100).',
    )
    parser.add_argument('--csv', type=Path, help='Use an existing Gutenberg CSV instead of downloading it.')
    parser.add_argument('--rdf', type=Path, help='Use an existing Gutenberg RDF tar.bz2 archive instead of downloading it.')
    args = parser.parse_args()
    if not 1 <= args.limit_per_category <= 50:
        parser.error('--limit-per-category must be between 1 and 50')
    if not 1 <= args.max_checks <= 1000:
        parser.error('--max-checks must be between 1 and 1000')
    known_ids = set(json.load(sys.stdin))
    original = SELECTION.read_bytes()
    original_hash = hashlib.sha256(original).digest()
    document = json.loads(original.decode('utf-8-sig'))
    if (
        not isinstance(document.get('categories'), dict)
        or set(document['categories']) != set(CATEGORIES)
        or any(not isinstance(value, list) for value in document['categories'].values())
    ):
        raise ValueError('Unexpected categories structure in the selection file')
    selected_ids = {str(book['sourceId']) for group in document['categories'].values() for book in group}
    with tempfile.TemporaryDirectory(prefix='foliosense-books-') as temp:
        temp = Path(temp)
        csv_path = args.csv or temp / 'pg_catalog.csv'
        rdf_path = args.rdf or temp / 'rdf-files.tar.bz2'
        if not args.csv:
            print('Downloading official Gutenberg catalog from its mirror...', flush=True)
            curl_download(CSV_URL, csv_path)
        candidates = {}
        with csv_path.open(encoding='utf-8-sig', newline='') as handle:
            reader = csv.DictReader(handle)
            if not REQUIRED_COLUMNS.issubset(reader.fieldnames or []):
                raise ValueError('CSV catalog is missing required columns')
            for row in reader:
                book_id = row['Text#'].strip()
                if (
                    not book_id.isdigit()
                    or book_id in known_ids
                    or book_id in selected_ids
                    or row['Type'].strip() != 'Text'
                    or row['Language'].strip().lower() != 'en'
                    or not row['Title'].strip()
                ):
                    continue
                matches = categories_for(row)
                if matches:
                    candidates[book_id] = {'row': row, 'categories': matches}
        if not args.rdf:
            print('Downloading the bulk RDF metadata archive; this can take several minutes...', flush=True)
            curl_download(RDF_URL, rdf_path)
        print('Matching catalog entries with RDF cover, text and rights metadata...', flush=True)
        metadata = parse_rdf(rdf_path, candidates)
        counts = {category: 0 for category in CATEGORIES}
        added = []
        checked = 0
        for book_id in sorted(metadata, key=int):
            record = candidates[book_id]
            category = next(
                (name for name in record['categories'] if counts[name] < args.limit_per_category),
                None,
            )
            if not category:
                continue
            cover = metadata[book_id]['cover']
            parsed = urlsplit(cover)
            expected_cover_prefix = f'/cache/epub/{book_id}/'
            if (
                parsed.scheme not in ('http', 'https')
                or parsed.hostname not in ('gutenberg.org', 'www.gutenberg.org')
                or not parsed.path.startswith(expected_cover_prefix)
            ):
                continue
            if checked >= args.max_checks:
                print(f'Stopped after {checked} candidate checks.', flush=True)
                break
            checked += 1
            mirror_cover = MIRROR + parsed.path
            cover_check = check_file(mirror_cover, temp / 'unused', True)
            if not cover_check:
                continue
            mirror_text = f'{MIRROR}/cache/epub/{book_id}/pg{book_id}.txt'
            text_check = check_file(mirror_text, temp / 'sample.txt', False)
            if not text_check:
                continue
            row = record['row']
            book = {
                'sourceId': book_id,
                'title': ' '.join(row['Title'].split()),
                'contributors': split_values(row['Authors']),
                'subjects': split_values(row['Subjects']),
                'bookshelves': split_values(row['Bookshelves']),
                'language': 'en',
                'gutenbergReleaseDate': row['Issued'],
                'sourcePage': f'https://www.gutenberg.org/ebooks/{book_id}',
                'coverMetadataReference': cover,
                'coverStatus': 'mirror_head_image_available',
                'ebookRightsStatement': metadata[book_id]['rights'],
                'coverReuseRights': 'unverified',
                'categoryRelevance': 'candidate_needs_human_review',
                'metadataDownloads': metadata[book_id]['downloads'],
                'coverCheck': {'status': 'available', **cover_check, 'mirrorUrl': mirror_cover},
                'textCheck': {**text_check, 'mirrorUrl': mirror_text},
                'discoveredAt': datetime.now(timezone.utc).isoformat(),
            }
            document['categories'][category].append(book)
            counts[category] += 1
            added.append(book_id)
            print(f"Candidate {book_id}: {category} ({counts[category]}/{args.limit_per_category})", flush=True)
            if all(count == args.limit_per_category for count in counts.values()):
                break
    if not added:
        print('No new candidates found. Selection file unchanged.')
        return
    if hashlib.sha256(SELECTION.read_bytes()).digest() != original_hash:
        raise RuntimeError('Selection file changed during discovery; no results were written')
    temporary = None
    try:
        with tempfile.NamedTemporaryFile(
            mode='w', encoding='utf-8', dir=SELECTION.parent,
            prefix='.books-', suffix='.tmp', delete=False,
        ) as handle:
            temporary = Path(handle.name)
            json.dump(document, handle, ensure_ascii=False, indent=2)
            handle.write('\n')
        os.replace(temporary, SELECTION)
    finally:
        if temporary and temporary.exists():
            temporary.unlink()
    print('Added candidates by category:', counts)
    print('Review relevance and cover rights before use. MongoDB was not modified.')


if __name__ == '__main__':
    try:
        main()
    except (OSError, ValueError, RuntimeError, subprocess.SubprocessError, tarfile.TarError) as error:
        print(f'Discovery failed: {error}', file=sys.stderr)
        sys.exit(1)
