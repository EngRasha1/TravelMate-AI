from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel

from .ai_service import ask_ai

app = FastAPI(title="TravelMate AI")


app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


class ChatRequest(BaseModel):
    message: str


@app.get("/")
def home():
    return {
        "message": "TravelMate AI is running ✈️"
    }


@app.post("/chat")
def chat(request: ChatRequest):
    try:
        answer = ask_ai(request.message)

        return {
            "success": True,
            "reply": answer
        }

    except Exception as e:
        return {
            "success": False,
            "reply": f"Something went wrong: {str(e)}"
        }