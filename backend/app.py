from flask import Flask, request, send_from_directory, jsonify
import os
import nbtlib

app = Flask(__name__)
UPLOAD_FOLDER = 'uploads'
os.makedirs(UPLOAD_FOLDER, exist_ok=True)

@app.route('/')
def index():
    return send_from_directory('../public', 'index.html')

@app.route('/<path:path>')
def static_files(path):
    return send_from_directory('../public', path)

@app.route('/upload', methods=['POST'])
def upload():
    file = request.files['file']
    if file.filename.endswith('.dat'):
        filepath = os.path.join(UPLOAD_FOLDER, file.filename)
        file.save(filepath)
        try:
            nbtfile = nbtlib.load(filepath)
            data = {
                "level": nbtfile.root.get("XpLevel", 0),
                "health": float(nbtfile.root.get("Health", 0)),
                "foodLevel": nbtfile.root.get("foodLevel", 0),
                "inventory": [item for item in nbtfile.root.get("Inventory", [])]
            }
            return jsonify(data)
        except Exception as e:
            return jsonify({"error": str(e)})
    return jsonify({"error": "Archivo inválido"})

if __name__ == '__main__':
    app.run(debug=True)
