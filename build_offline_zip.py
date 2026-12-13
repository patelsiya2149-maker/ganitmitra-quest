import os
import zipfile

ROOT_DIR = os.path.dirname(os.path.abspath(__file__))
ZIP_FILENAME = os.path.join(ROOT_DIR, 'ganitmitra-quest-offline.zip')
PUBLIC_ZIP = os.path.join(ROOT_DIR, 'public', 'ganitmitra-quest-offline.zip')

os.makedirs(os.path.join(ROOT_DIR, 'public'), exist_ok=True)

EXCLUDE_DIRS = {
    'node_modules',
    'dist',
    '.git',
    '.cache',
    '__pycache__',
    '.parcel-cache',
}

EXCLUDE_FILES = {
    'ganitmitra-quest-offline.zip',
    'students_data.json',
}

def create_zip(target_path):
    with zipfile.ZipFile(target_path, 'w', zipfile.ZIP_DEFLATED) as zipf:
        for root, dirs, files in os.walk(ROOT_DIR):
            # prune excluded directories
            dirs[:] = [d for d in dirs if d not in EXCLUDE_DIRS]
            
            for file in files:
                if file in EXCLUDE_FILES or file.endswith('.zip'):
                    continue
                file_path = os.path.join(root, file)
                rel_path = os.path.relpath(file_path, ROOT_DIR)
                # Avoid nesting public/zip into zip
                if rel_path.startswith('public/ganitmitra-quest-offline.zip'):
                    continue
                zipf.write(file_path, arcname=rel_path)
    print(f"Created {target_path} successfully. Size: {os.path.getsize(target_path)} bytes")

create_zip(ZIP_FILENAME)
# Copy to public for direct web browser download
import shutil
shutil.copyfile(ZIP_FILENAME, PUBLIC_ZIP)
print(f"Copied to {PUBLIC_ZIP} successfully.")
