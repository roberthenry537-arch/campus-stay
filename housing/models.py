from django.conf import settings
from django.db import models


class Villa(models.Model):
    name = models.CharField(max_length=120, unique=True)
    area_note = models.CharField(max_length=255, blank=True)
    is_active = models.BooleanField(default=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["name"]

    def __str__(self):
        return self.name


class CaretakerProfile(models.Model):
    user = models.OneToOneField(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="caretaker_profile",
    )
    villa = models.ForeignKey(
        Villa,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="caretakers",
    )
    full_name = models.CharField(max_length=150)
    phone = models.CharField(max_length=30)
    whatsapp_number = models.CharField(max_length=30, blank=True)
    profile_photo = models.ImageField(upload_to="caretakers/", blank=True, null=True)
    is_super_admin = models.BooleanField(default=False)

    def __str__(self):
        villa_label = self.villa.name if self.villa else "All Villas"
        return f"{self.full_name} ({villa_label})"


class Room(models.Model):
    ROW_CHOICES = [
        ("A", "Row A"),
        ("B", "Row B"),
        ("C", "Row C"),
        ("D", "Row D"),
        ("E", "Row E"),
        ("F", "Row F"),
        ("G", "Row G"),
    ]

    villa = models.ForeignKey(Villa, on_delete=models.CASCADE, related_name="rooms")
    row = models.CharField(max_length=5, choices=ROW_CHOICES, default="A")
    room_number = models.CharField(max_length=40)
    room_type = models.CharField(max_length=120)
    price = models.PositiveIntegerField(default=300000)
    features = models.TextField(
        default="Running water, NEPA electricity + backup generator, tiled self-contain"
    )
    photo = models.ImageField(upload_to="rooms/", blank=True, null=True)
    is_booked = models.BooleanField(default=False)
    booked_by_name = models.CharField(max_length=150, blank=True)

    class Meta:
        ordering = ["villa__name", "row", "room_number"]
        unique_together = ("villa", "room_number")

    def __str__(self):
        return f"{self.villa.name} - {self.room_number}"


class BookingRecord(models.Model):
    ENTRY_CHOICES = [
        ("BOOKING", "Booking"),
        ("WAITLIST", "Waitlist"),
    ]

    PAYMENT_STATUS_CHOICES = [
        ("PENDING", "Pending"),
        ("PAID", "Paid"),
        ("FAILED", "Failed"),
        ("NOT_APPLICABLE", "Not Applicable"),
    ]

    room = models.ForeignKey(Room, on_delete=models.CASCADE, related_name="bookings")
    entry_type = models.CharField(max_length=15, choices=ENTRY_CHOICES)
    student_name = models.CharField(max_length=150)
    student_phone = models.CharField(max_length=30)
    student_whatsapp = models.CharField(max_length=30, blank=True)
    student_dept = models.CharField(max_length=150)
    price_at_booking = models.PositiveIntegerField()
    payment_reference = models.CharField(max_length=100, blank=True, db_index=True)
    payment_status = models.CharField(
        max_length=20,
        choices=PAYMENT_STATUS_CHOICES,
        default="NOT_APPLICABLE",
    )
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-created_at"]

    def __str__(self):
        return f"{self.entry_type}: {self.student_name} -> {self.room}"