"""
URL configuration for campusstay_backend project.

The `urlpatterns` list routes URLs to views. For more information please see:
    https://docs.djangoproject.com/en/6.1/topics/http/urls/
Examples:
Function views
    1. Add an import:  from my_app import views
    2. Add a URL to urlpatterns:  path('', views.home, name='home')
Class-based views
    1. Add an import:  from other_app.views import Home
    2. Add a URL to urlpatterns:  path('', Home.as_view(), name='home')
Including another URLconf
    1. Import the include() function: from django.urls import include, path
    2. Add a URL to urlpatterns:  path('blog/', include('blog.urls'))
"""
from pathlib import Path
from django.conf import settings
from django.conf.urls.static import static
from django.contrib import admin
from django.http import FileResponse, Http404
from django.urls import include, path

BASE_DIR = Path(__file__).resolve().parent.parent


def serve_root_file(request, filename):
    file_path = BASE_DIR / filename
    if not file_path.exists() or not file_path.is_file():
        raise Http404("File not found")
    return FileResponse(open(file_path, "rb"))


urlpatterns = [
    path("admin/", admin.site.urls),
    path("api/", include("housing.urls")),
    path("", lambda request: serve_root_file(request, "index.html"), name="home"),
    path("app.js", lambda request: serve_root_file(request, "app.js"), name="app-js"),
    path("style.css", lambda request: serve_root_file(request, "style.css"), name="style-css"),
]

if settings.DEBUG:
    urlpatterns += static(settings.MEDIA_URL, document_root=settings.MEDIA_ROOT)