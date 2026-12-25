"""What is safe to spend today. Pure arithmetic, so it can be tested exhaustively."""

from dataclasses import dataclass


@dataclass(frozen=True)
class Allowance:
    free: int
    daily: int
    left_today: int


def work_out(
    *,
    held: int,
    card_dues: int,
    people_dues: int,
    bills: int,
    piggy_saved: int,
    piggy_planned: int,
    buffer: int,
    spent_today: int,
    swept_today: int,
    days: int,
    unit: int,
) -> Allowance:
    """Share what is truly free over the days until payday, today included.

    `free` already reflects today's spending, so it is added back before sharing. That keeps
    the day's figure steady while spending counts against it one for one. Overspending is
    never forgiven: it lowers `free`, and so every later day. Rounded down to whole `unit`s.
    """
    free = held - card_dues - people_dues - bills - piggy_saved - piggy_planned - buffer
    used_today = spent_today + swept_today
    daily = max(0, (free + used_today) // days) // unit * unit
    return Allowance(free=free, daily=daily, left_today=daily - used_today)
