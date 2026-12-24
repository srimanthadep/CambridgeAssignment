"""Build the fixed synthetic evaluation set, before running any extractor."""

from pathlib import Path
from engine import save, verify

BASE = Path(__file__).resolve().parent
CASES = [
    (
        "H01",
        "I1",
        "Priya",
        "2027-01-11",
        [
            (
                "investor",
                "My employer shut our division last Thursday. I'm out of a job.",
            ),
            ("investor", "I'd like to set aside ₹6,40,000 for rent and bills."),
            (
                "investor",
                "My sticking point is having to wait days before I can touch the cash.",
            ),
            ("counsellor", "I'll email the withdrawal timings by Friday."),
        ],
        [
            (
                1,
                "life_event",
                "Investor lost her job after the division closed",
                "investor",
                None,
                "2027-01-07",
            ),
            (2, "goal", "Reserve money for rent and bills", "investor", 640000, None),
            (
                3,
                "objection",
                "Concern about delays accessing the cash",
                "investor",
                None,
                None,
            ),
            (
                4,
                "follow_up",
                "Email withdrawal timings",
                "counsellor",
                None,
                "2027-01-15",
            ),
        ],
    ),
    (
        "H02",
        "I2",
        "Kabir",
        "2027-02-10",
        [
            ("investor", "Dad's surgery has been scheduled for March."),
            ("investor", "For the hospital, earmark eighteen lakh by 15 March."),
            ("counsellor", "Will you forward the estimate?"),
            ("investor", "You'll have the hospital estimate from me tomorrow."),
        ],
        [
            (
                1,
                "life_event",
                "Father's surgery is scheduled",
                "father",
                None,
                "2027-03",
            ),
            (
                2,
                "goal",
                "Earmark money for the hospital",
                "investor",
                1800000,
                "2027-03-15",
            ),
            (
                4,
                "follow_up",
                "Provide the hospital estimate",
                "investor",
                None,
                "2027-02-11",
            ),
        ],
    ),
    (
        "H03",
        "I3",
        "Leena",
        "2027-03-01",
        [
            ("investor", "The statement won't download on my laptop."),
            ("counsellor", "Try the new download button."),
            ("investor", "That worked, thanks. Bye."),
        ],
        [],
    ),
    (
        "H04",
        "I4",
        "Sanjay",
        "2027-03-04",
        [
            (
                "investor",
                "My youngest is due in July. We're budgeting for parental leave.",
            ),
            (
                "investor",
                "The target for six months off is one crore twenty lakh. Have that available by June.",
            ),
            ("investor", "No lock-ins, please. We might need the money early."),
            ("counsellor", "Let me send you the paperwork on Monday."),
        ],
        [
            (
                1,
                "life_event",
                "Investor is expecting a child",
                "investor",
                None,
                "2027-07",
            ),
            (
                2,
                "goal",
                "Have parental leave reserve available",
                "investor",
                12000000,
                "2027-06",
            ),
            (
                3,
                "objection",
                "Rejects lock-ins because money may be needed early",
                "investor",
                None,
                None,
            ),
            (4, "follow_up", "Send paperwork Monday", "counsellor", None, "2027-03-08"),
        ],
    ),
    (
        "H05",
        "I1",
        "Priya",
        "2027-02-08",
        [
            (
                "investor",
                "I received the timings. My new employer gave me a start date of 22 February.",
            ),
            (
                "investor",
                "Change the rent and bills buffer to ₹4,00,000. Same purpose, smaller cushion.",
            ),
            ("counsellor", "We'll revisit the buffer on 1 March."),
            ("investor", "Agreed."),
        ],
        [
            (
                1,
                "life_event",
                "Investor has a new employer and a start date",
                "investor",
                None,
                "2027-02-22",
            ),
            (2, "goal", "Reduce the rent and bills reserve", "investor", 400000, None),
            (3, "follow_up", "Revisit the buffer", "counsellor", None, "2027-03-01"),
        ],
    ),
    (
        "H06",
        "I5",
        "Anil",
        "2027-04-05",
        [
            ("investor", "I want to replace the delivery van in two years."),
            ("counsellor", "How much will the replacement take?"),
            (
                "investor",
                "Twenty-two lakh for that van. I won't borrow to make up any shortfall.",
            ),
            (
                "counsellor",
                "I'll prepare a cash-flow worksheet before our call on 12 April.",
            ),
        ],
        [
            (3, "goal", "Fund a replacement delivery van", "investor", 2200000, "2029"),
            (
                3,
                "objection",
                "Unwilling to borrow to fill a shortfall",
                "investor",
                None,
                None,
            ),
            (
                4,
                "follow_up",
                "Prepare a cash-flow worksheet",
                "counsellor",
                None,
                "2027-04-12",
            ),
        ],
    ),
    (
        "H07",
        "I6",
        "Neha",
        "2027-04-19",
        [
            ("investor", "Bonus aaya kal, eight lakh credited."),
            ("investor", "October tak ghar ki repairs ke liye teen lakh chahiye."),
            (
                "investor",
                "Online form bharne mein darr lagta hai. Last time galat details save ho gayi thi.",
            ),
            ("counsellor", "I'll call tomorrow to go through the form with you."),
        ],
        [
            (
                1,
                "life_event",
                "Investor received a bonus yesterday",
                "investor",
                800000,
                "2027-04-18",
            ),
            (
                2,
                "goal",
                "Set funds aside for home repairs by October",
                "investor",
                300000,
                "2027-10",
            ),
            (
                3,
                "objection",
                "Worried about entering incorrect details online",
                "investor",
                None,
                None,
            ),
            (
                4,
                "follow_up",
                "Call to walk through the form",
                "counsellor",
                None,
                "2027-04-20",
            ),
        ],
    ),
    (
        "H08",
        "I7",
        "Maya",
        "2027-05-04",
        [
            (
                "counsellor",
                "You previously mentioned buying land. Is that still the plan?",
            ),
            (
                "investor",
                "Drop the land idea. Instead, my son needs ₹12 lakh for college by August.",
            ),
            ("counsellor", "Can I send you a brochure?"),
            ("investor", "No brochures. I'll send his fee schedule next week."),
        ],
        [
            (
                2,
                "goal",
                "Pay for son's college instead of buying land",
                "son",
                1200000,
                "2027-08",
            ),
            (
                4,
                "follow_up",
                "Send son's fee schedule next week",
                "investor",
                None,
                None,
            ),
        ],
    ),
    (
        "H09",
        "I8",
        "Vijay",
        "2027-06-07",
        [
            ("investor", "My shop lease was renewed yesterday."),
            (
                "investor",
                "The point is to have ₹9,00,000 ready for fitting out the shop by December.",
            ),
            ("counsellor", "I'll get back to you once I have the revised invoice."),
        ],
        [
            (
                1,
                "life_event",
                "Shop lease was renewed yesterday",
                "investor",
                None,
                "2027-06-06",
            ),
            (2, "goal", "Save for fitting out the shop", "investor", 900000, "2027-12"),
            (
                3,
                "follow_up",
                "Get back to investor after receiving invoice",
                "counsellor",
                None,
                None,
            ),
        ],
    ),
    (
        "H10",
        "I2",
        "Kabir",
        "2027-03-23",
        [
            ("investor", "You got my email with the estimate, right?"),
            ("counsellor", "Yes, thank you."),
            (
                "investor",
                "It turned out to be only eleven lakh for the same surgery. Keep that aside until 6 April.",
            ),
            (
                "investor",
                "I'm hesitant to move more right now because we don't have the final bill.",
            ),
            ("counsellor", "I'll call on 7 April. Can you send the final bill first?"),
            ("investor", "Yes, I'll send the final bill on 6 April."),
        ],
        [
            (
                3,
                "goal",
                "Reserve the revised surgery amount",
                "investor",
                1100000,
                "2027-04-06",
            ),
            (
                4,
                "objection",
                "Hesitant to move more before seeing the final bill",
                "investor",
                None,
                None,
            ),
            (5, "follow_up", "Call the investor", "counsellor", None, "2027-04-07"),
            (6, "follow_up", "Send the final bill", "investor", None, "2027-04-06"),
        ],
    ),
]

if __name__ == "__main__":
    for name in ("transcripts", "labels"):
        (BASE / name).mkdir(exist_ok=True)
    for cid, iid, name, day, dialog, gold in CASES:
        call = dict(
            call_id=cid,
            investor_id=iid,
            investor_name=name,
            date=day,
            turns=[
                dict(turn=i, speaker=s, text=t) for i, (s, t) in enumerate(dialog, 1)
            ],
        )
        result = dict(
            call_id=cid,
            signals=[
                dict(
                    type=k,
                    summary=summary,
                    subject=owner,
                    amount_inr=amount,
                    timeframe=due,
                    evidence=dict(turn=i, quote=dialog[i - 1][1]),
                )
                for i, k, summary, owner, amount, due in gold
            ],
        )
        verify(call, result)
        save(BASE / "transcripts" / f"{cid}.json", call)
        save(BASE / "labels" / f"{cid}.json", result)
