from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from app.api.routes import router
from app.core.db import engine
from app.core.models import File  # ensure model import
from app.core.db import Base
import uvicorn

app = FastAPI(title="Document Processing API")

# allow both localhost and 127.0.0.1 during dev
origins = [
    "http://localhost:5173",
    "http://127.0.0.1:5173",
]

app.add_middleware(
    CORSMiddleware,
    allow_origins=origins,      # or ["*"] during quick dev (not for prod)
    allow_credentials=True,
    allow_methods=["*"],        # GET, POST, PUT, DELETE, OPTIONS, ...
    allow_headers=["*"],        # Authorization, Content-Type, etc.
    max_age=86400,              # cache preflight for a day
)

@app.on_event("startup")
def on_startup():
    # Create tables if they do not exist
    Base.metadata.create_all(bind=engine)

app.include_router(router)

@app.get("/")
async def root():
    return {"message": "Welcome to the Document Processing API"} 

if __name__ == "__main__":
    uvicorn.run(app, host="0.0.0.0", port=8000, reload=True)
