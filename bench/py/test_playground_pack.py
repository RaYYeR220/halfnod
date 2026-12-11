import collections

import playground_pack as pp


def el(i, y, text="", tag="a"):
    return {"id": str(i), "tag": tag, "text": text, "bbox": [0, y, 10, 10], "clickable": True}


def task(tid, website="site", n=5, ops=None, task_text="Find a red dress under $50", empty_at=None):
    ops = ops or ["CLICK", "TYPE"] + ["CLICK"] * (n - 2)
    steps = []
    for i in range(n):
        steps.append(
            {
                "taskId": tid,
                "step": i,
                "nSteps": n,
                "website": website,
                "task": task_text,
                "op": ops[i],
                "target": [] if i == empty_at else ["1"],
                "els": [el(1, 100), el(2, 2000)],
            }
        )
    return steps


def test_personal_details_detected():
    assert pp.has_personal_details("Book a table for James Smith at 7 pm")
    assert pp.has_personal_details("Send it to jane.doe@example.com")
    assert pp.has_personal_details("Call 415-555-0100 to confirm")
    assert pp.has_personal_details("Play a rock song from the artist zukisuzuki")
    assert not pp.has_personal_details("Find a one-way flight from New York to San Diego on May 5")


def test_greeting_on_page_rejected():
    s = task("t")[0]
    s["els"].append(el(3, 10, text="Hi, Robert"))
    assert pp.page_shows_person(s)
    assert not pp.page_shows_person(task("t")[0])


def test_eligibility_rules():
    assert pp.eligible(task("ok"))
    assert not pp.eligible(task("short", n=3))
    assert not pp.eligible(task("long", n=9))
    assert not pp.eligible(task("notype", ops=["CLICK"] * 5))
    assert not pp.eligible(task("empty", empty_at=2))
    assert not pp.eligible(task("name", task_text="Buy a gift for Emily Clark"))
    assert not pp.eligible(task("partial")[:-1])


def test_crop_height():
    s = task("t")[0]
    assert pp.crop_height(s, 5000) == 1080  # target near the top
    s["target"] = ["2"]
    assert pp.crop_height(s, 5000) == 2400  # target y 2000 + 400
    assert pp.crop_height(s, 2100) == 2100  # clipped to the page
    assert pp.crop_height(s, 900) == 900


def test_pick_tasks_round_robin_by_site():
    tasks = collections.OrderedDict()
    for tid, site in [("a1", "a"), ("a2", "a"), ("a3", "a"), ("b1", "b"), ("bad", "b")]:
        tasks[tid] = task(tid, website=site, n=3 if tid == "bad" else 5)
    assert pp.pick_tasks(tasks, 3) == ["a1", "b1", "a2"]


def test_scrub_masks_emails_everywhere():
    s = task("t")[0]
    s["els"][0]["label"] = "Google Account: Pat (someone.else@example.co.uk)"
    out = pp.scrub(s)
    assert out["els"][0]["label"] == "Google Account: Pat ([email])"
    assert out["els"][1] == s["els"][1]
    assert s["els"][0]["label"].endswith("example.co.uk)")  # input untouched
