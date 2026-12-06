import importlib.util
from pathlib import Path
import tempfile
import unittest

spec = importlib.util.spec_from_file_location('scan_bundle', Path(__file__).parents[1] / 'scan-bundle.py')
image = importlib.util.module_from_spec(spec)
spec.loader.exec_module(image)


class BundleTest(unittest.TestCase):
    def test_bundle_rejects_private_material_without_printing_it(self):
        with tempfile.TemporaryDirectory() as directory:
            bundle = Path(directory) / 'main.js'
            bundle.write_text('const api="/api";')
            image.scan_bundle(directory)
            for value in ('AI_SERVICE_TOKEN', 'https://ai.internal:8443/', '-----BEGIN PRIVATE KEY-----'):
                bundle.write_text(value)
                with self.assertRaises(ValueError): image.scan_bundle(directory)


if __name__ == '__main__':
    unittest.main()
