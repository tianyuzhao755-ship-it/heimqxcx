from html.parser import HTMLParser
from pathlib import Path
class P(HTMLParser):
    def __init__(self):
        super().__init__(); self.stack=[]; self.errors=[]
    def handle_starttag(self,tag,attrs):
        if tag in ('image','input','br','hr','meta','link','template') and tag!='template':
            return
        self.stack.append(tag)
    def handle_startendtag(self,tag,attrs): pass
    def handle_endtag(self,tag):
        if tag in ('image','input','br','hr','meta','link'): return
        if not self.stack: self.errors.append(f'extra </{tag}>'); return
        if self.stack[-1]!=tag:
            self.errors.append(f'mismatch </{tag}> vs <{self.stack[-1]}>')
            if tag in self.stack:
                while self.stack and self.stack[-1]!=tag: self.stack.pop()
                if self.stack: self.stack.pop()
        else: self.stack.pop()
for f in ['miniprogram/pages/events/events.wxml','miniprogram/pages/event-detail/event-detail.wxml','miniprogram/components/activity-entry-sheet/activity-entry-sheet.wxml']:
    p=P(); p.feed(Path(f).read_text(encoding='utf-8'))
    print(f, 'errors', p.errors[:5], 'unclosed', p.stack[-5:])
