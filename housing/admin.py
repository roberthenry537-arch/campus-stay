from django.contrib import admin
from .models import BookingRecord, CaretakerProfile, Room, Villa


@admin.register(Villa)
class VillaAdmin(admin.ModelAdmin):
    list_display = ("name", "area_note", "is_active", "created_at")
    search_fields = ("name", "area_note")


@admin.register(CaretakerProfile)
class CaretakerProfileAdmin(admin.ModelAdmin):
    list_display = ("full_name", "user", "villa", "phone", "is_super_admin")
    list_filter = ("is_super_admin", "villa")
    search_fields = ("full_name", "phone", "user__username")


@admin.register(Room)
class RoomAdmin(admin.ModelAdmin):
    list_display = ("room_number", "villa", "row", "room_type", "price", "is_booked")
    list_filter = ("villa", "row", "is_booked")
    search_fields = ("room_number", "room_type", "booked_by_name")


@admin.register(BookingRecord)
class BookingRecordAdmin(admin.ModelAdmin):
    list_display = (
        "entry_type",
        "student_name",
        "student_phone",
        "room",
        "price_at_booking",
        "created_at",
    )
    list_filter = ("entry_type", "room__villa")
    search_fields = ("student_name", "student_phone", "student_dept")