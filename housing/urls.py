from django.urls import path
from .views import (
    AuthLoginView,
    AuthLogoutView,
    BookingCreateListView,
    CaretakerDirectoryView,
    CaretakerMeView,
    CSRFTokenView,
    PaystackInitializeView,
    PaystackVerifyView,
    RoomDetailUpdateDeleteView,
    RoomListCreateView,
    VillaListCreateView,
)

urlpatterns = [
    path("csrf/", CSRFTokenView.as_view(), name="api-csrf"),
    path("villas/", VillaListCreateView.as_view(), name="api-villas"),
    path("rooms/", RoomListCreateView.as_view(), name="api-rooms"),
    path("rooms/<int:pk>/", RoomDetailUpdateDeleteView.as_view(), name="api-room-detail"),
    path("bookings/", BookingCreateListView.as_view(), name="api-bookings"),
    path("payments/initialize/", PaystackInitializeView.as_view(), name="api-paystack-initialize"),
    path("payments/verify/", PaystackVerifyView.as_view(), name="api-paystack-verify"),
    path("auth/login/", AuthLoginView.as_view(), name="api-login"),
    path("auth/logout/", AuthLogoutView.as_view(), name="api-logout"),
    path("caretakers/me/", CaretakerMeView.as_view(), name="api-caretaker-me"),
    path("caretakers/", CaretakerDirectoryView.as_view(), name="api-caretakers"),
]