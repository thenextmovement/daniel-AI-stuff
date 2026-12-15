"""Constrained direct Trello access for the AutoQuote development pilot."""
import json
from pathlib import Path
import urllib.parse
import urllib.request

CARD = "6b1a995ed8ce8f368d7e371f"
NOVA = "6b1ab6a6427f1be122eca532"
BOARD = "63d10c34105771f01ccf4296"
LIST = "6b1a8638fbead44d363b97ba"
AUTHORIZATION = Path.home() / ".config/autoquote-pilot/trello.authorization"


def get_card(card_id=CARD):
    if card_id not in {CARD, NOVA}:
        raise ValueError("Card outside AutoQuote pilot")
    query = urllib.parse.urlencode({
        "fields": "id,idBoard,idList,name,desc,idLabels,shortUrl,idAttachmentCover,closed",
        "attachments": "true", "attachment_fields": "id,name,url,mimeType,date",
        "customFieldItems": "true", "actions": "commentCard", "actions_limit": "20",
        "action_fields": "id,data,date,type,idMemberCreator",
    })
    request = urllib.request.Request(
        "https://api.trello.com/1/cards/" + card_id + "?" + query,
        headers={"Authorization": AUTHORIZATION.read_text().strip(), "Accept": "application/json"},
    )
    with urllib.request.urlopen(request, timeout=15) as response:
        card = json.load(response)
    if [card["id"], card["idBoard"], card["idList"]] != [card_id, BOARD, LIST] or card["closed"]:
        raise RuntimeError("Trello card outside correction pilot")
    return card


def get_attachment(card, attachment_id):
    """Fetch a current-card attachment without forwarding Trello auth to object storage."""
    import re

    attachment = next((a for a in card["attachments"] if a["id"] == attachment_id), None)
    if not attachment or attachment.get("mimeType") not in {"image/png", "image/jpeg"}:
        raise ValueError("Current PNG or JPEG attachment required")
    address = urllib.parse.urlsplit(attachment["url"])
    expected = f"/1/cards/{card['id']}/attachments/{attachment_id}/download/"
    if (address.scheme, address.netloc) != ("https", "trello.com") or not address.path.startswith(expected):
        raise ValueError("Trello attachment URL outside scope")
    if not re.fullmatch(r"[a-f0-9]{24}", attachment_id):
        raise ValueError("Invalid attachment ID")

    class AttachmentRedirect(urllib.request.HTTPRedirectHandler):
        def redirect_request(self, req, fp, code, message, headers, new_url):
            target = urllib.parse.urlsplit(new_url)
            host = target.hostname or ""
            allowed = host in {"trello.com", "api.trello.com"} or host.endswith(
                (".amazonaws.com", ".trello.com", ".atlassian.com", ".atl-paas.net")
            )
            if target.scheme != "https" or not allowed or target.username or target.port not in (None, 443):
                raise ValueError("Unexpected Trello attachment redirect")
            redirected = super().redirect_request(req, fp, code, message, headers, new_url)
            redirected.remove_header("Authorization")
            return redirected

    req = urllib.request.Request(attachment["url"])
    req.add_unredirected_header("Authorization", AUTHORIZATION.read_text().strip())
    opener = urllib.request.build_opener(AttachmentRedirect())
    with opener.open(req, timeout=20) as response:
        data = response.read(8 * 1024 * 1024 + 1)
    if not data or len(data) > 8 * 1024 * 1024:
        raise ValueError("Trello attachment is empty or too large")
    if data.startswith(b"\x89PNG\r\n\x1a\n"):
        return data, ".png"
    if data.startswith(b"\xff\xd8\xff"):
        return data, ".jpg"
    raise ValueError("Attachment is not a valid image")
