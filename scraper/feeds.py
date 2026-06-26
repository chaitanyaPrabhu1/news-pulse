"""Feed registry.

Each feed has a stable `source` key (used as the canonical source name across the
whole system) and the public RSS URL. Add/remove outlets here — nothing else in the
pipeline hardcodes a source.
"""

FEEDS = [
    {"source": "BBC News", "url": "http://feeds.bbci.co.uk/news/rss.xml"},
    {"source": "NPR", "url": "https://feeds.npr.org/1001/rss.xml"},
    {"source": "The Guardian", "url": "https://www.theguardian.com/world/rss"},
    {"source": "Al Jazeera", "url": "https://www.aljazeera.com/xml/rss/all.xml"},
]
