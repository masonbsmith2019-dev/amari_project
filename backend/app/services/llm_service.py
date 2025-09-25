from openai import OpenAI
from app.core.config import settings

client = OpenAI(api_key=settings.API_KEY)


def extract_field_from_document(document_text):
    """
    Use LLM to extract specific field from document text.
    
    Args:
        document_text: Text from the document
        
    Returns:
        str: Extracted field value
    """

    prompt = f"Extract structured shipping data from the following text:\n\n{document_text}\n\nReturn JSON only."

    response = client.chat.completions.create(
        model="gpt-4o-mini",
        messages=[
            {"role": "system", "content": "You are an information extraction assistant."},
            {"role": "user", "content": prompt}
        ],
        temperature=0
    )
    return response.choices[0].message.content
