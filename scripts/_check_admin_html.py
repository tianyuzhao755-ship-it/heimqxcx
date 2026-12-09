import re
from pathlib import Path

base = Path(__file__).resolve().parent.parent
html = (base / ".stage" / "frontend" / "social-activity-admin.html").read_text(encoding="utf-8")
js = (base / ".stage" / "frontend" / "social-activity-admin.js").read_text(encoding="utf-8")

ids = re.findall(r'\bid="([^"]+)"', html)
dups = {i for i in ids if ids.count(i) > 1}
print("duplicate ids:", sorted(dups))

refs = set(re.findall(r"getElementById\('([^']+)'\)", js))
missing = sorted(r for r in refs if r not in set(ids))
print("missing ids referenced by js:", missing)

# naive tag balance for common containers
for tag in ("div", "form", "aside", "section", "table", "nav"):
    opens = len(re.findall(rf"<{tag}\b", html))
    closes = len(re.findall(rf"</{tag}>", html))
    print(f"{tag}: {opens} open / {closes} close")

# ensure the new panel/tabs exist
for needle in ("id=\"tabVote\"", "data-tab=\"vote\"", "id=\"voteOptionList\"", "id=\"adminVoteResults\""):
    print(needle, needle in html)
