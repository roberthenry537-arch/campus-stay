from rest_framework import serializers
from .models import BookingRecord, CaretakerProfile, Room, Villa


class VillaSerializer(serializers.ModelSerializer):
    class Meta:
        model = Villa
        fields = ["id", "name", "area_note", "is_active"]


class CaretakerProfileSerializer(serializers.ModelSerializer):
    villa_name = serializers.CharField(source="villa.name", read_only=True, default="")
    username = serializers.CharField(source="user.username", read_only=True)
    profile_photo_url = serializers.SerializerMethodField()

    class Meta:
        model = CaretakerProfile
        fields = [
            "id",
            "username",
            "villa",
            "villa_name",
            "full_name",
            "phone",
            "whatsapp_number",
            "profile_photo",
            "profile_photo_url",
            "is_super_admin",
        ]
        read_only_fields = ["id", "username", "villa_name", "profile_photo_url", "is_super_admin"]

    def get_profile_photo_url(self, obj):
        request = self.context.get("request")
        if obj.profile_photo and hasattr(obj.profile_photo, "url"):
            return request.build_absolute_uri(obj.profile_photo.url) if request else obj.profile_photo.url
        return None


class RoomSerializer(serializers.ModelSerializer):
    villa_name = serializers.CharField(source="villa.name", read_only=True)
    photo_url = serializers.SerializerMethodField()

    class Meta:
        model = Room
        fields = [
            "id",
            "villa",
            "villa_name",
            "row",
            "room_number",
            "room_type",
            "price",
            "features",
            "photo",
            "photo_url",
            "is_booked",
            "booked_by_name",
        ]
        read_only_fields = ["id", "villa_name", "photo_url"]

    def get_photo_url(self, obj):
        request = self.context.get("request")
        if obj.photo and hasattr(obj.photo, "url"):
            return request.build_absolute_uri(obj.photo.url) if request else obj.photo.url
        return None


class BookingRecordSerializer(serializers.ModelSerializer):
    room_number = serializers.CharField(source="room.room_number", read_only=True)
    villa_name = serializers.CharField(source="room.villa.name", read_only=True)

    class Meta:
        model = BookingRecord
        fields = [
            "id",
            "room",
            "room_number",
            "villa_name",
            "entry_type",
            "student_name",
            "student_phone",
            "student_whatsapp",
            "student_dept",
            "price_at_booking",
            "payment_reference",
            "payment_status",
            "created_at",
        ]
        read_only_fields = [
            "id",
            "room_number",
            "villa_name",
            "price_at_booking",
            "payment_reference",
            "payment_status",
            "created_at",
        ]