from django.shortcuts import render

# Create your views here.
from django.contrib.auth import authenticate, login, logout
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
        student_dept = str(request.data.get("student_dept", "")).strip()

        if not all([room_id, student_name, student_phone, student_dept]):
            return Response(
                {"detail": "Room, student name, phone, and department are required."},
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

        record = BookingRecord.objects.create(
            room=room,
            entry_type=entry_type,
            student_name=student_name,
            student_phone=student_phone,
            student_dept=student_dept,
            price_at_booking=room.price,
        )

        return Response(
            {
                "booking": BookingRecordSerializer(record).data,
                "room": RoomSerializer(room, context={"request": request}).data,
            },
            status=status.HTTP_201_CREATED,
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