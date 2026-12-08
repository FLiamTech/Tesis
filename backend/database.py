import os
from dotenv import load_dotenv
from pymongo import MongoClient

load_dotenv()

MONGO_URI = os.getenv("MONGO_URI")
DB_NAME = os.getenv("DB_NAME", "invernadero_iot")

client = MongoClient(MONGO_URI)
db = client[DB_NAME]

col_lecturas = db["lecturas"]
col_config = db["configuracion"]
col_usuarios = db["usuarios"]