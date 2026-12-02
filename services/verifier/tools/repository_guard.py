"""Control compartido de las herramientas: lo que sale de fotos reales no puede quedar en el repo."""

from pathlib import Path

REPOSITORY_ROOT = Path(__file__).resolve().parents[3]


def require_outside_repository(output: Path) -> None:
    """Las fotos reales y lo que se lee de ellas tienen datos de terceros: fuera del repositorio."""
    resolved = output.resolve()
    if resolved.is_relative_to(REPOSITORY_ROOT):
        raise SystemExit(
            f"La carpeta de salida {resolved} está dentro del repositorio ({REPOSITORY_ROOT}). "
            "Elegí una carpeta fuera del repositorio para no subir datos de fotos reales."
        )
