import importlib.util
import io
import json
import tarfile
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

SCRIPT = Path(__file__).resolve().parent.parent / 'scripts' / 'discover_public_books.py'
spec = importlib.util.spec_from_file_location('discover_public_books', SCRIPT)
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)

class DiscoveryTests(unittest.TestCase):
    def test_subject_categories_exclude_fiction(self):
        row = {'Subjects': 'Astronomy', 'Bookshelves': 'Category: Science - Physics'}
        self.assertEqual(module.categories_for(row), ['science'])
        self.assertEqual(module.categories_for({'Subjects': 'Science -- Fiction', 'Bookshelves': 'Category: Novels'}), [])

    def test_rdf_requires_cover_text_and_us_rights(self):
        xml = b'''<rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#" xmlns:pgterms="http://www.gutenberg.org/2009/pgterms/" xmlns:dcterms="http://purl.org/dc/terms/">
          <pgterms:ebook><dcterms:rights>Public domain in the USA.</dcterms:rights>
          <pgterms:file rdf:about="https://www.gutenberg.org/cache/epub/12/pg12.cover.medium.jpg" />
          <pgterms:file rdf:about="https://www.gutenberg.org/ebooks/12.txt.utf-8" />
          </pgterms:ebook></rdf:RDF>'''
        with tempfile.TemporaryDirectory() as directory:
            archive = Path(directory) / 'records.tar.bz2'
            with tarfile.open(archive, 'w:bz2') as handle:
                info = tarfile.TarInfo('cache/epub/12/pg12.rdf')
                info.size = len(xml)
                handle.addfile(info, io.BytesIO(xml))
            self.assertIn('12', module.parse_rdf(archive, {'12': {}}))
            self.assertNotIn('13', module.parse_rdf(archive, {'13': {}}))

    def test_rejects_other_hosts_without_network_request(self):
        with patch.object(module.subprocess, 'run', side_effect=AssertionError('network called')):
            self.assertIsNone(module.check_file('https://example.org/image.jpg', Path('unused'), True))

    def test_discovery_preserves_existing_and_skips_database_ids(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            selection = root / 'books.json'
            original = {'notes': ['Keep this note'], 'categories': {name: [] for name in module.CATEGORIES}}
            original['categories']['science'].append({'sourceId': '10', 'title': 'Existing'})
            selection.write_text(json.dumps(original), encoding='utf-8')
            catalog = root / 'catalog.csv'
            catalog.write_text('Text#,Type,Issued,Title,Language,Authors,Subjects,LoCC,Bookshelves\n10,Text,2020-01-01,Existing,en,Author,Astronomy,Q,Category: Science - Physics\n11,Text,2020-01-01,In DB,en,Author,Astronomy,Q,Category: Science - Physics\n12,Text,2020-01-01,New,en,Author,Astronomy,Q,Category: Science - Physics\n13,Text,2020-01-01,French,fr,Author,Astronomy,Q,Category: Science - Physics\n', encoding='utf-8')
            metadata = {'12': {'cover': 'https://www.gutenberg.org/cache/epub/12/pg12.cover.medium.jpg', 'rights': 'Public domain in the USA.', 'downloads': 1}}
            arguments = ['discover', '--csv', str(catalog), '--rdf', str(root / 'unused.bz2'), '--limit-per-category', '1']
            cover = {'http_status': '200', 'content_type': 'image/jpeg'}
            text = {'http_status': '206', 'content_type': 'text/plain', 'method': 'utf8_prefix_sample', 'sample_bytes': 42}
            with patch.object(module, 'SELECTION', selection), patch.object(module.sys, 'argv', arguments), patch.object(module.sys, 'stdin', io.StringIO('["11"]')), patch.object(module, 'parse_rdf', return_value=metadata) as parse, patch.object(module, 'check_file', side_effect=[cover, text]):
                module.main()
            self.assertEqual(set(parse.call_args.args[1]), {'12'})
            output = json.loads(selection.read_text(encoding='utf-8'))
            self.assertEqual(output['notes'], original['notes'])
            self.assertEqual(output['categories']['science'][0], original['categories']['science'][0])
            self.assertEqual(output['categories']['science'][1]['sourceId'], '12')
            self.assertEqual(output['categories']['science'][1]['coverReuseRights'], 'unverified')

if __name__ == '__main__':
    unittest.main()
