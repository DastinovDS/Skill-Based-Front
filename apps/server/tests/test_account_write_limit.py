"""#1215: the small writes to the own account (colour, tutorial flags) are limited per player."""

import pytest
from fastapi.testclient import TestClient

from gow_server.app import create_app
from gow_server.settings import Settings

FLAGS = {
    "offer_off": True,
    "first_match": False,
    "first_match_id": None,
    "hints": ["H1"],
    "hints_off": False,
}
COLOUR = ("/api/me/colour", {"colour": "shell"})
TUTORIAL = ("/api/me/tutorial", FLAGS)


def guest(client: TestClient, nick: str) -> dict[str, str]:
    token = client.post("/api/guest", json={"nick": nick}).json()["token"]
    return {"Authorization": f"Bearer {token}"}


@pytest.mark.parametrize(("path", "body"), [COLOUR, TUTORIAL], ids=["colour", "tutorial"])
def test_a_write_past_the_limit_is_429_for_that_player_only(
    settings: Settings, path: str, body: dict[str, object]
) -> None:
    limited = settings.model_copy(
        update={"account_write_rate_limit": 3, "account_write_rate_window_s": 100}
    )
    with TestClient(create_app(limited)) as client:
        alice, bob = guest(client, "alice"), guest(client, "bobby")
        for _ in range(3):
            assert client.put(path, json=body, headers=alice).status_code == 200
        refused = client.put(path, json=body, headers=alice)
        assert refused.status_code == 429
        assert 0 < int(refused.headers["Retry-After"]) <= 100
        assert client.put(path, json=body, headers=bob).status_code == 200
        # Reading the own account is not limited.
        assert client.get("/api/me", headers=alice).status_code == 200


def test_the_two_writes_share_the_limit(settings: Settings) -> None:
    limited = settings.model_copy(update={"account_write_rate_limit": 2})
    with TestClient(create_app(limited)) as client:
        alice = guest(client, "alice")
        assert client.put(COLOUR[0], json=COLOUR[1], headers=alice).status_code == 200
        assert client.put(TUTORIAL[0], json=TUTORIAL[1], headers=alice).status_code == 200
        assert client.put(COLOUR[0], json=COLOUR[1], headers=alice).status_code == 429


def test_the_default_leaves_room_for_two_choices_a_second() -> None:
    settings = Settings()
    assert (settings.account_write_rate_limit, settings.account_write_rate_window_s) == (120, 60)
