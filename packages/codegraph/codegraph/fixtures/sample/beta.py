# Sample workspace: beta module.
def normalize_text(text: str) -> str:
    return " ".join(text.split()).lower()

def find_tokens(text: str) -> list[str]:
    return normalize_text(text).split(" ")
