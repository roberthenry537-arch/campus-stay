import os
import uuid
from decimal import Decimal

import requests
from django.conf import settings
from django.contrib.auth import authenticate, login, logout
from django.db import transaction
from django.shortcuts import get_object_or_404
from django.utils.decorators import method_decorator
from django.views.decorators.csrf import ensure_csrf_cookie
from rest_framework import permissions, status
from rest_framework.parsers import FormParser, JSONParser, MultiPartParser
from rest_framework.response import Response
from rest_framework.views import APIView

from .models import BookingRecord, CaretakerProfile, Room, Villa
from .serializers import (
    BookingRecordSerializer,
    CaretakerProfileSerializer,
    RoomSerializer,
    VillaSerializer,
)

PAYSTACK_BASE_URL = "https://api.paystack.co"


def _get_paystack_secret_key():
    key = getattr(settings, "PAYSTACK_SECRET_KEY", "") or os.environ.get(
        "PAYSTACK_SECRET_KEY", ""
    )
    return str(key).strip()


def _get_caretaker_profile(user):
    if not user or not user.is_authenticated:
        return None
    profile, _ = CaretakerProfile.objects.get_or_create(
        user=user,
        defaults={
            "full_name": user.get_full_name() or user.username,
            "phone": "",
            "is_super_admin": bool(user.is_superuser or user.is_staff),
        },
    )
    if (user.is_superuser or user.is_staff) and not profile.is_super_admin:
        profile.is_super_admin = True
        profile.save(update_fields=["is_super_admin"])
    return profile


def _can_manage_villa(profile, villa_id):
    if not profile:
        return False
    if profile.is_super_admin:
        return True
    return profile.villa_id is not None and int(profile.villa_id) == int(villa_id)


def _paystack_headers(secret_key):
    return {
        "Authorization": f"Bearer {secret_key}",
        "Content-Type": "application/json",
    }


def _to_kobo(amount):
    return int((Decimal(str(amount)) * Decimal("100")).quantize(Decimal("1")))


class CSRFTokenView(APIView):
    permission_classes = [permissions.AllowAny]

    @method_decorator(ensure_csrf_cookie)
    def get(self, request):
        return Response({"detail": "CSRF cookie set."})


class VillaListCreateView(APIView):
    parser_classes = [JSONParser, FormParser, MultiPartParser]

    def get_permissions(self):
        if self.request.method == "GET":
            return [permissions.AllowAny()]
        return [permissions.IsAuthenticated()]

    def get(self, request):
        villas = Villa.objects.filter(is_active=True)
        serializer = VillaSerializer(villas, many=True, context={"request": request})
        return Response(serializer.data)

    def post(self, request):
        profile = _get_caretaker_profile(request.user)
        if not profile or not profile.is_super_admin:
            return Response(
                {"detail": "Only a Super Admin can add new villas."},
                status=status.HTTP_403_FORBIDDEN,
            )

        serializer = VillaSerializer(data=request.data, context={"request": request})
        if serializer.is_valid():
            serializer.save()
            return Response(serializer.data, status=status.HTTP_201_CREATED)
        return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)


class RoomListCreateView(APIView):
    parser_classes = [JSONParser, FormParser, MultiPartParser]

    def get_permissions(self):
        if self.request.method == "GET":
            return [permissions.AllowAny()]
        return [permissions.IsAuthenticated()]

    def get(self, request):
        queryset = Room.objects.select_related("villa").all()

        villa_param = request.query_params.get("villa", "").strip()
        row_param = request.query_params.get("row", "").strip()
        status_param = request.query_params.get("status", "").strip().lower()

        if villa_param and villa_param.lower() != "all":
            if villa_param.isdigit():
                queryset = queryset.filter(villa_id=int(villa_param))
            else:
                queryset = queryset.filter(villa__name__iexact=villa_param)

        if row_param and row_param.lower() != "all":
            queryset = queryset.filter(row__iexact=row_param)

        if status_param == "available":
            queryset = queryset.filter(is_booked=False)
        elif status_param == "booked":
            queryset = queryset.filter(is_booked=True)

        serializer = RoomSerializer(queryset, many=True, context={"request": request})
        return Response(serializer.data)

    def post(self, request):
        profile = _get_caretaker_profile(request.user)
        villa_id = request.data.get("villa") or (profile.villa_id if profile else None)

        if not villa_id:
            return Response(
                {"detail": "Villa is required to create a room."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        if not _can_manage_villa(profile, villa_id):
            return Response(
                {"detail": "You do not have permission to add rooms to this villa."},
                status=status.HTTP_403_FORBIDDEN,
            )

        data = request.data.copy()
        data["villa"] = villa_id
        serializer = RoomSerializer(data=data, context={"request": request})
        if serializer.is_valid():
            serializer.save()
            return Response(serializer.data, status=status.HTTP_201_CREATED)
        return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)


class RoomDetailUpdateDeleteView(APIView):
    permission_classes = [permissions.IsAuthenticated]
    parser_classes = [JSONParser, FormParser, MultiPartParser]

    def patch(self, request, pk):
        room = get_object_or_404(Room, pk=pk)
        profile = _get_caretaker_profile(request.user)
        if not _can_manage_villa(profile, room.villa_id):
            return Response(
                {"detail": "You can only update rooms in your assigned villa."},
                status=status.HTTP_403_FORBIDDEN,
            )

        serializer = RoomSerializer(
            room, data=request.data, partial=True, context={"request": request}
        )
        if serializer.is_valid():
            updated_room = serializer.save()
            if not updated_room.is_booked and "booked_by_name" not in request.data:
                updated_room.booked_by_name = ""
                updated_room.save(update_fields=["booked_by_name"])
            return Response(
                RoomSerializer(updated_room, context={"request": request}).data
            )
        return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)

    def delete(self, request, pk):
        room = get_object_or_404(Room, pk=pk)
        profile = _get_caretaker_profile(request.user)
        if not _can_manage_villa(profile, room.villa_id):
            return Response(
                {"detail": "You can only delete rooms in your assigned villa."},
                status=status.HTTP_403_FORBIDDEN,
            )
        room.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)


class BookingCreateListView(APIView):
    parser_classes = [JSONParser, FormParser, MultiPartParser]

    def get_permissions(self):
        if self.request.method == "POST":
            return [permissions.AllowAny()]
        return [permissions.IsAuthenticated()]

    def get(self, request):
        profile = _get_caretaker_profile(request.user)
        queryset = BookingRecord.objects.select_related("room", "room__villa").all()
        if profile and not profile.is_super_admin and profile.villa_id:
            queryset = queryset.filter(room__villa_id=profile.villa_id)
        serializer = BookingRecordSerializer(queryset, many=True)
        return Response(serializer.data)

    def post(self, request):
        room_id = request.data.get("room")
        entry_type = str(request.data.get("entry_type", "BOOKING")).upper()
        student_name = str(request.data.get("student_name", "")).strip()
        student_phone = str(request.data.get("student_phone", "")).strip()
        student_whatsapp = str(
            request.data.get("student_whatsapp", student_phone)
        ).strip()
        student_dept = str(request.data.get("student_dept", "")).strip()

        if not all([room_id, student_name, student_phone, student_whatsapp, student_dept]):
            return Response(
                {
                    "detail": "Room, student name, phone, WhatsApp number, and department are required."
                },
                status=status.HTTP_400_BAD_REQUEST,
            )

        if entry_type not in ("BOOKING", "WAITLIST"):
            return Response(
                {"detail": "Invalid entry type. Use BOOKING or WAITLIST."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        room = get_object_or_404(Room, pk=room_id)

        if entry_type == "BOOKING":
            if room.is_booked:
                return Response(
                    {"detail": "This room is already booked. Join the waitlist instead."},
                    status=status.HTTP_400_BAD_REQUEST,
                )
            room.is_booked = True
            room.booked_by_name = student_name
            room.save(update_fields=["is_booked", "booked_by_name"])

        create_kwargs = {
            "room": room,
            "entry_type": entry_type,
            "student_name": student_name,
            "student_phone": student_phone,
            "student_dept": student_dept,
            "price_at_booking": room.price,
        }
        if hasattr(BookingRecord, "student_whatsapp"):
            create_kwargs["student_whatsapp"] = student_whatsapp

        record = BookingRecord.objects.create(**create_kwargs)

        return Response(
            {
                "booking": BookingRecordSerializer(record).data,
                "room": RoomSerializer(room, context={"request": request}).data,
            },
            status=status.HTTP_201_CREATED,
        )


class PaystackInitializeView(APIView):
    permission_classes = [permissions.AllowAny]

    def post(self, request):
        secret_key = _get_paystack_secret_key()
        if not secret_key:
            return Response(
                {"detail": "Paystack is not configured on the server yet."},
                status=status.HTTP_503_SERVICE_UNAVAILABLE,
            )

        room_id = request.data.get("room")
        student_name = str(request.data.get("student_name", "")).strip()
        student_email = str(request.data.get("student_email", "")).strip()
        student_phone = str(request.data.get("student_phone", "")).strip()
        student_whatsapp = str(
            request.data.get("student_whatsapp", student_phone)
        ).strip()
        student_dept = str(request.data.get("student_dept", "")).strip()
        callback_url = str(request.data.get("callback_url", "")).strip()

        if not all([room_id, student_name, student_email, student_phone, student_dept]):
            return Response(
                {
                    "detail": "Room, student name, email, phone/WhatsApp, and department are required."
                },
                status=status.HTTP_400_BAD_REQUEST,
            )

        room = get_object_or_404(Room.objects.select_related("villa"), pk=room_id)
        if room.is_booked:
            return Response(
                {"detail": "This room is already booked. Please join the waitlist."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        reference = f"CS-{uuid.uuid4().hex[:12].upper()}"
        amount_kobo = _to_kobo(room.price)

        payload = {
            "email": student_email,
            "amount": amount_kobo,
            "currency": "NGN",
            "reference": reference,
            "metadata": {
                "room_id": room.id,
                "room_code": getattr(room, "room_number", room.id),
                "villa_name": room.villa.name,
                "student_name": student_name,
                "student_phone": student_phone,
                "student_whatsapp": student_whatsapp,
                "student_dept": student_dept,
            },
        }
        if callback_url:
            payload["callback_url"] = callback_url

        try:
            resp = requests.post(
                f"{PAYSTACK_BASE_URL}/transaction/initialize",
                json=payload,
                headers=_paystack_headers(secret_key),
                timeout=20,
            )
            body = resp.json()
        except requests.RequestException:
            return Response(
                {"detail": "Unable to reach Paystack right now. Please try again."},
                status=status.HTTP_502_BAD_GATEWAY,
            )

        if not resp.ok or not body.get("status"):
            return Response(
                {"detail": body.get("message", "Paystack initialization failed.")},
                status=status.HTTP_400_BAD_REQUEST,
            )

        record_kwargs = {
            "room": room,
            "entry_type": "BOOKING",
            "student_name": student_name,
            "student_phone": student_phone,
            "student_dept": student_dept,
            "price_at_booking": room.price,
        }
        if hasattr(BookingRecord, "student_whatsapp"):
            record_kwargs["student_whatsapp"] = student_whatsapp
        if hasattr(BookingRecord, "payment_reference"):
            record_kwargs["payment_reference"] = reference
        if hasattr(BookingRecord, "payment_status"):
            record_kwargs["payment_status"] = "PENDING"

        record = BookingRecord.objects.create(**record_kwargs)
        paystack_data = body.get("data", {})

        return Response(
            {
                "reference": paystack_data.get("reference", reference),
                "authorization_url": paystack_data.get("authorization_url"),
                "access_code": paystack_data.get("access_code"),
                "booking": BookingRecordSerializer(record).data,
            },
            status=status.HTTP_201_CREATED,
        )


class PaystackVerifyView(APIView):
    permission_classes = [permissions.AllowAny]

    def get(self, request):
        reference = str(request.query_params.get("reference", "")).strip()
        if not reference:
            return Response(
                {"detail": "Payment reference is required."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        secret_key = _get_paystack_secret_key()
        if not secret_key:
            return Response(
                {"detail": "Paystack is not configured on the server yet."},
                status=status.HTTP_503_SERVICE_UNAVAILABLE,
            )

        try:
            resp = requests.get(
                f"{PAYSTACK_BASE_URL}/transaction/verify/{reference}",
                headers=_paystack_headers(secret_key),
                timeout=20,
            )
            body = resp.json()
        except requests.RequestException:
            return Response(
                {"detail": "Could not verify payment with Paystack right now."},
                status=status.HTTP_502_BAD_GATEWAY,
            )

        tx_data = body.get("data") or {}
        if not resp.ok or not body.get("status") or tx_data.get("status") != "success":
            return Response(
                {
                    "paid": False,
                    "status": tx_data.get("status", "failed"),
                    "detail": body.get("message", "Payment has not succeeded."),
                },
                status=status.HTTP_400_BAD_REQUEST,
            )

        with transaction.atomic():
            record = BookingRecord.objects.select_for_update().select_related("room").filter(
                payment_reference=reference
            ).first() if hasattr(BookingRecord, "payment_reference") else None

            if not record:
                return Response(
                    {"detail": "No booking record matches this reference."},
                    status=status.HTTP_404_NOT_FOUND,
                )

            expected_kobo = _to_kobo(record.price_at_booking)
            if int(tx_data.get("amount", 0)) < expected_kobo:
                return Response(
                    {"detail": "Paid amount is less than the room session price."},
                    status=status.HTTP_400_BAD_REQUEST,
                )

            room = Room.objects.select_for_update().get(pk=record.room_id)
            if room.is_booked and room.booked_by_name and room.booked_by_name != record.student_name:
                return Response(
                    {
                        "paid": True,
                        "conflict": True,
                        "detail": "Payment succeeded, but this room was just claimed. Contact the caretaker.",
                    },
                    status=status.HTTP_409_CONFLICT,
                )

            room.is_booked = True
            room.booked_by_name = record.student_name
            room.save(update_fields=["is_booked", "booked_by_name"])

            if hasattr(record, "payment_status"):
                record.payment_status = "PAID"
                record.save(update_fields=["payment_status"])

        return Response(
            {
                "paid": True,
                "reference": reference,
                "booking": BookingRecordSerializer(record).data,
                "room": RoomSerializer(room, context={"request": request}).data,
            }
        )


class AuthLoginView(APIView):
    permission_classes = [permissions.AllowAny]

    def post(self, request):
        username = str(request.data.get("username", "")).strip()
        password = str(request.data.get("password", ""))

        user = authenticate(request, username=username, password=password)
        if not user:
            return Response(
                {"detail": "Invalid username or password."},
                status=status.HTTP_401_UNAUTHORIZED,
            )

        login(request, user)
        profile = _get_caretaker_profile(user)
        return Response(
            {
                "authenticated": True,
                "profile": CaretakerProfileSerializer(
                    profile, context={"request": request}
                ).data,
            }
        )


class AuthLogoutView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request):
        logout(request)
        return Response({"authenticated": False, "detail": "Logged out."})


class CaretakerMeView(APIView):
    permission_classes = [permissions.IsAuthenticated]
    parser_classes = [JSONParser, FormParser, MultiPartParser]

    def get(self, request):
        profile = _get_caretaker_profile(request.user)
        serializer = CaretakerProfileSerializer(profile, context={"request": request})
        return Response({"authenticated": True, "profile": serializer.data})

    def patch(self, request):
        profile = _get_caretaker_profile(request.user)
        allowed_fields = {}
        for field in ("full_name", "phone", "profile_photo"):
            if field in request.data:
                allowed_fields[field] = request.data[field]

        serializer = CaretakerProfileSerializer(
            profile, data=allowed_fields, partial=True, context={"request": request}
        )
        if serializer.is_valid():
            serializer.save()
            return Response({"authenticated": True, "profile": serializer.data})
        return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)


class CaretakerDirectoryView(APIView):
    permission_classes = [permissions.AllowAny]

    def get(self, request):
        profiles = CaretakerProfile.objects.select_related("villa", "user").all()
        serializer = CaretakerProfileSerializer(
            profiles, many=True, context={"request": request}
        )
        return Response(serializer.data)