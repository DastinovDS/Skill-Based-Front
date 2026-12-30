"""scripts/publish_shots.sh: only the head branch of a pull request writes its `shots/<PR>`.

A bare repository stands for origin and a stub for `gh`, so no real branch is touched.
"""

import os
import shutil
import subprocess
from pathlib import Path

import pytest

SCRIPT = Path(__file__).resolve().parents[1] / "scripts" / "publish_shots.sh"

# `gh pr view <N> ...`: the head branch of the pull requests of the test; any other number fails.
GH_STUB = """#!/bin/sh
case "$3" in
  7) echo feature/mine ;;
  8) echo feature/theirs ;;
  *) echo "Could not resolve to a PullRequest" >&2; exit 1 ;;
esac
"""

pytestmark = pytest.mark.skipif(os.name == "nt", reason="a bash script")


class Repo:
    def __init__(self, tmp_path: Path) -> None:
        self.origin = tmp_path / "origin.git"
        self.work = tmp_path / "work"
        stub = tmp_path / "bin" / "gh"
        stub.parent.mkdir()
        stub.write_text(GH_STUB, encoding="utf-8")
        stub.chmod(0o755)
        # No git settings of the machine, and none of an outer git command.
        self.env = {k: v for k, v in os.environ.items() if not k.startswith("GIT_")}
        self.env |= {
            "PATH": f"{stub.parent}{os.pathsep}{os.environ['PATH']}",
            "GIT_CONFIG_GLOBAL": os.devnull,
            "GIT_CONFIG_NOSYSTEM": "1",
        }
        self.git(tmp_path, "init", "-q", "--bare", str(self.origin))
        self.git(tmp_path, "init", "-q", "-b", "feature/mine", str(self.work))
        self.git(self.work, "remote", "add", "origin", str(self.origin))
        shot = self.work / ".shots" / "after" / "map.png"
        shot.parent.mkdir(parents=True)
        shot.write_bytes(b"png of the first run")

    def git(self, cwd: Path, *args: str) -> str:
        return subprocess.run(
            ["git", *args], cwd=cwd, env=self.env, check=True, capture_output=True, text=True
        ).stdout

    def publish(self, number: str) -> subprocess.CompletedProcess[str]:
        bash = shutil.which("bash")
        assert bash is not None
        return subprocess.run(
            [bash, str(SCRIPT), number],
            cwd=self.work,
            env=self.env,
            capture_output=True,
            text=True,
        )

    def branches(self) -> str:
        return self.git(self.origin, "for-each-ref", "--format=%(refname:short) %(objectname)")


@pytest.fixture
def repo(tmp_path: Path) -> Repo:
    return Repo(tmp_path)


def test_publishes_and_republishes_under_the_own_pr(repo: Repo) -> None:
    first = repo.publish("7")
    assert first.returncode == 0, first.stderr
    assert "/blob/shots/7/after/map.png?raw=true" in first.stdout
    before = repo.branches()

    (repo.work / ".shots" / "after" / "map.png").write_bytes(b"png of the second run")
    second = repo.publish("7")
    assert second.returncode == 0, second.stderr
    assert repo.branches() != before
    assert repo.git(repo.origin, "show", "shots/7:after/map.png") == "png of the second run"


@pytest.mark.parametrize(
    ("number", "told"),
    [
        ("1184", "Open the PR first"),  # an issue
        ("8", "give the number of your own PR"),  # another branch's PR
        ("feature/mine", "is not a number"),
    ],
)
def test_refuses_and_leaves_origin_as_it_was(repo: Repo, number: str, told: str) -> None:
    # The pictures of the other PR, already on origin.
    repo.git(
        repo.work,
        "-c",
        "user.name=t",
        "-c",
        "user.email=t@localhost",
        "commit",
        "-q",
        "--allow-empty",
        "-m",
        "theirs",
    )
    repo.git(repo.work, "push", "-q", "origin", "HEAD:refs/heads/shots/8")
    before = repo.branches()

    result = repo.publish(number)

    assert result.returncode != 0
    assert told in result.stderr
    assert repo.branches() == before


def test_a_local_branch_of_another_name_publishes_by_its_upstream(repo: Repo) -> None:
    repo.git(
        repo.work,
        "-c",
        "user.name=t",
        "-c",
        "user.email=t@localhost",
        "commit",
        "-q",
        "--allow-empty",
        "-m",
        "work",
    )
    repo.git(repo.work, "push", "-q", "origin", "HEAD:refs/heads/feature/mine")
    repo.git(repo.work, "fetch", "-q", "origin")
    repo.git(repo.work, "checkout", "-q", "-b", "local-name", "--track", "origin/feature/mine")

    result = repo.publish("7")

    assert result.returncode == 0, result.stderr
