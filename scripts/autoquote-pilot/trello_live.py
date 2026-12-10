"""Constrained direct Trello access for the AutoQuote development pilot."""
import json
from pathlib import Path
import urllib.parse
import urllib.request

CARD = "6b1a995ed8ce8f368d7e371f"
BOARD = "63d10c34105771f01ccf4296"
LIST = "6b1a8638fbead44d363b97ba"
AUTHORIZATION = Path.home() / ".config/autoquote-pilot/trello.authorization"


def get_card():
    query = urllib.parse.urlencode({
        "fields": "id,idBoard,idList,name,desc,idLabels,shortUrl,idAttachmentCover,closed",
        "attachments": "true", "attachment_fields": "id,name,url,mimeType,date",
        "customFieldItems": "true", "actions": "commentCard", "actions_limit": "20",
        "action_fields": "id,data,date,type,idMemberCreator",
    })
    request = urllib.request.Request(
        "https://api.trello.com/1/cards/" + CARD + "?" + query,
        headers={"Authorization": AUTHORIZATION.read_text().strip(), "Accept": "application/json"},
    )
    with urllib.request.urlopen(request, timeout=15) as response:
        card = json.load(response)
    if [card["id"], card["idBoard"], card["idList"]] != [CARD, BOARD, LIST] or card["closed"]:
        raise RuntimeError("Trello card outside correction pilot")
    return card
