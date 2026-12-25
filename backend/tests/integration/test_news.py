from app.data import repository
from app.data.news import NewsItem, add_news_item, list_news_items


def test_news_items_can_be_added_and_listed_with_existing_schema(monkeypatch, tmp_path):
    monkeypatch.setattr(repository, "DB_PATH", tmp_path / "news.db")
    repository.init_db()

    created = add_news_item(
        NewsItem(
            ticker="BBCA",
            headline="Laba tumbuh positif",
            url="https://example.test/news/bbca",
            published_at="2026-12-25T09:00:00+07:00",
            fetched_at="2026-12-25T09:05:00+07:00",
            source="Example News",
            license_note="Public headline, source attribution retained.",
        )
    )

    items = list_news_items("BBCA")

    assert len(items) == 1
    assert items[0]["id"] == created["id"]
    assert items[0]["headline"] == created["headline"]
    assert items[0]["sentiment_label"] == "positif"
