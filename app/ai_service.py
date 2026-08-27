from openai import OpenAI
from .config import AI_API_KEY

client = OpenAI(
    api_key=AI_API_KEY,
    base_url="https://openrouter.ai/api/v1"
)


def ask_ai(message: str) -> str:
    response = client.chat.completions.create(
        model="openai/gpt-4o-mini",
        messages=[
            {
                "role": "system",
                "content": "You are TravelMate AI, a helpful AI travel planning assistant."
            },
            {
                "role": "user",
                "content": message
            }
        ]
    )

    return response.choices[0].message.content