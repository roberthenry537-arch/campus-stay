from django.core.management.base import BaseCommand
from housing.models import Room, Villa


SHILOH_ROWS = {
    "A": [f"A{i}" for i in range(1, 9)],  # A1 - A8
    "B": [f"B{i}" for i in range(1, 9)],  # B1 - B8
    "C": [f"C{i}" for i in range(1, 4)],  # C1 - C3
    "D": [f"D{i}" for i in range(1, 4)],  # D1 - D3
    "E": [f"E{i}" for i in range(1, 4)],  # E1 - E3
    "F": [f"F{i}" for i in range(1, 4)],  # F1 - F3
}

NEIGHBORING_VILLAS = [
    ("Doyas Villa", "Neighboring student estate near campus"),
    ("Camp David", "Neighboring student estate near campus"),
]


class Command(BaseCommand):
    help = "Seed Shiloh Villa (Rows A-B: 1-8, Rows C-F: 1-3, N300,000), Doyas Villa, and Camp David."

    def handle(self, *args, **options):
        shiloh, _ = Villa.objects.get_or_create(
            name="Shiloh Villa",
            defaults={"area_note": "Primary student estate (Rows A-F)"},
        )

        # Remove any unbooked A9/B9 rooms if they were previously created
        Room.objects.filter(
            villa=shiloh,
            room_number__in=["A9", "B9"],
            is_booked=False,
        ).delete()

        created_rooms = 0
        for row_code, room_numbers in SHILOH_ROWS.items():
            for room_no in room_numbers:
                _, created = Room.objects.get_or_create(
                    villa=shiloh,
                    room_number=room_no,
                    defaults={
                        "row": row_code,
                        "room_type": f"Row {row_code} Student Room",
                        "price": 300000,
                        "features": "Running water, NEPA electricity + backup generator",
                        "is_booked": False,
                        "booked_by_name": "",
                    },
                )
                if created:
                    created_rooms += 1

        created_villas = 0
        for villa_name, note in NEIGHBORING_VILLAS:
            _, created = Villa.objects.get_or_create(
                name=villa_name,
                defaults={"area_note": note},
            )
            if created:
                created_villas += 1

        self.stdout.write(
            self.style.SUCCESS(
                f"Seed complete: {created_rooms} new Shiloh Villa rooms added, "
                f"{created_villas} neighboring villas ensured."
            )
        )