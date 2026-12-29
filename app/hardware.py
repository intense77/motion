"""Hardware-Erkennung und Profilauflösung für docu-motion."""

from __future__ import annotations

import json
import os
import re
import shutil
import subprocess
from dataclasses import asdict, dataclass, field
from pathlib import Path
from typing import Any, Optional

REPO_ROOT = Path(__file__).resolve().parent.parent
DEFAULT_PROFILES_PATH = REPO_ROOT / "config" / "profiles.yaml"

INTERESTING_ENCODERS = (
    "h264_nvenc",
    "hevc_nvenc",
    "av1_nvenc",
    "prores_ks",
    "libx264",
)

MIN_RAM_FOR_WORKSTATION_GIB = 32.0
MIN_RAM_FOR_FLUX_GIB = 28.0
MIN_VRAM_LARGE_GIB = 20.0
MIN_SWAP_WARNING_GIB = 8.0


@dataclass
class GpuInfo:
    index: int
    name: str
    vram_gib: float
    compute_cap: Optional[tuple[int, int]] = None

    @property
    def arch_tag(self) -> Optional[str]:
        if self.compute_cap is None:
            return None
        return f"sm_{self.compute_cap[0]}{self.compute_cap[1]}"


@dataclass
class TorchInfo:
    installed: bool = False
    version: Optional[str] = None
    cuda_available: bool = False
    cuda_version: Optional[str] = None
    arch_list: list[str] = field(default_factory=list)


@dataclass
class SystemInfo:
    gpus: list[GpuInfo]
    ram_gib: float
    swap_gib: float
    ffmpeg_path: Optional[str]
    ffmpeg_encoders: list[str]
    torch: TorchInfo


@dataclass
class ResolvedProfile:
    profile_name: str
    selection_reason: str
    execution_mode: str
    devices: list[str]
    interactive_device: str
    batch_device: str
    keep_models_warm: bool
    single_gpu_job_lock: bool
    dtype: str
    allow_bf16: bool
    allow_fp8: bool
    attention_backend: str
    max_work_px: int
    max_stage_px: int
    depth_process_res: int
    sam_variant_preference: list[str]
    inpaint_hq_backend: str
    enable_sdxl_inpaint: bool
    enable_sam3: bool
    enable_flux_fill: bool
    flux_backend: str
    selected_encoder: str
    available_encoders: list[str]
    hf_offline: bool
    models_dir: str
    projects_dir: str
    warnings: list[str] = field(default_factory=list)
    system: dict[str, Any] = field(default_factory=dict)


def _parse_compute_cap(raw: str) -> Optional[tuple[int, int]]:
    match = re.match(r"^\s*(\d+)\.(\d+)\s*$", raw or "")
    if not match:
        return None
    return (int(match.group(1)), int(match.group(2)))


def _detect_ram_and_swap_gib() -> tuple[float, float]:
    meminfo = Path("/proc/meminfo")
    if not meminfo.exists():
        return (0.0, 0.0)

    values_kib: dict[str, int] = {}
    for line in meminfo.read_text(encoding="utf-8", errors="ignore").splitlines():
        match = re.match(r"^(MemTotal|SwapTotal):\s+(\d+)\s+kB", line)
        if match:
            values_kib[match.group(1)] = int(match.group(2))

    ram_gib = values_kib.get("MemTotal", 0) / (1024.0 * 1024.0)
    swap_gib = values_kib.get("SwapTotal", 0) / (1024.0 * 1024.0)
    return (round(ram_gib, 2), round(swap_gib, 2))


def _detect_gpus_nvidia_smi() -> list[GpuInfo]:
    if not shutil.which("nvidia-smi"):
        return []

    queries = (
        ("index,name,memory.total,compute_cap", True),
        ("index,name,memory.total", False),
    )
    for query_fields, has_cc in queries:
        try:
            proc = subprocess.run(
                [
                    "nvidia-smi",
                    f"--query-gpu={query_fields}",
                    "--format=csv,noheader,nounits",
                ],
                capture_output=True,
                text=True,
                timeout=5,
                check=False,
            )
        except (OSError, subprocess.SubprocessError):
            return []

        if proc.returncode != 0 or not proc.stdout.strip():
            continue

        gpus: list[GpuInfo] = []
        for line in proc.stdout.strip().splitlines():
            parts = [part.strip() for part in line.split(",")]
            if len(parts) < 3:
                continue
            try:
                index = int(parts[0])
                name = parts[1]
                vram_gib = round(float(parts[2]) / 1024.0, 2)
            except ValueError:
                continue
            cc = _parse_compute_cap(parts[3]) if has_cc and len(parts) >= 4 else None
            gpus.append(GpuInfo(index=index, name=name, vram_gib=vram_gib, compute_cap=cc))
        if gpus:
            return gpus

    return []


def _inspect_torch(detect_gpus_fallback: bool) -> tuple[TorchInfo, list[GpuInfo]]:
    try:
        import torch  # type: ignore
    except ImportError:
        return (TorchInfo(installed=False), [])

    info = TorchInfo(
        installed=True,
        version=getattr(torch, "__version__", None),
        cuda_available=bool(torch.cuda.is_available()),
        cuda_version=getattr(torch.version, "cuda", None),
    )

    get_arch_list = getattr(torch.cuda, "get_arch_list", None)
    if callable(get_arch_list):
        try:
            info.arch_list = list(get_arch_list())
        except Exception:
            info.arch_list = []

    fallback_gpus: list[GpuInfo] = []
    if detect_gpus_fallback and info.cuda_available:
        for idx in range(torch.cuda.device_count()):
            props = torch.cuda.get_device_properties(idx)
            fallback_gpus.append(
                GpuInfo(
                    index=idx,
                    name=props.name,
                    vram_gib=round(props.total_memory / (1024.0**3), 2),
                    compute_cap=(props.major, props.minor),
                )
            )

    return (info, fallback_gpus)


def _detect_ffmpeg_encoders() -> tuple[Optional[str], list[str]]:
    ffmpeg_path = shutil.which("ffmpeg")
    if not ffmpeg_path:
        return (None, [])

    try:
        proc = subprocess.run(
            [ffmpeg_path, "-hide_banner", "-encoders"],
            capture_output=True,
            text=True,
            timeout=5,
            check=False,
        )
    except (OSError, subprocess.SubprocessError):
        return (ffmpeg_path, [])

    found: set[str] = set()
    for line in proc.stdout.splitlines():
        match = re.match(r"^\s*V\S{5}\s+(\S+)", line)
        if match and match.group(1) in INTERESTING_ENCODERS:
            found.add(match.group(1))

    ordered = [enc for enc in INTERESTING_ENCODERS if enc in found]
    return (ffmpeg_path, ordered)


def detect_system() -> SystemInfo:
    ram_gib, swap_gib = _detect_ram_and_swap_gib()
    gpus = _detect_gpus_nvidia_smi()
    torch_info, torch_gpus = _inspect_torch(detect_gpus_fallback=not gpus)
    if not gpus and torch_gpus:
        gpus = torch_gpus
    ffmpeg_path, ffmpeg_encoders = _detect_ffmpeg_encoders()
    return SystemInfo(
        gpus=gpus,
        ram_gib=ram_gib,
        swap_gib=swap_gib,
        ffmpeg_path=ffmpeg_path,
        ffmpeg_encoders=ffmpeg_encoders,
        torch=torch_info,
    )


def _load_profiles_yaml(profiles_path: Path) -> dict[str, dict[str, Any]]:
    if not profiles_path.exists():
        raise FileNotFoundError(f"Profildatei nicht gefunden: {profiles_path}")
    try:
        import yaml  # type: ignore
    except ImportError as exc:
        raise RuntimeError(
            "PyYAML fehlt. Bitte im venv installieren: pip install pyyaml"
        ) from exc

    data = yaml.safe_load(profiles_path.read_text(encoding="utf-8")) or {}
    profiles = data.get("profiles")
    if not isinstance(profiles, dict) or not profiles:
        raise ValueError(f"Ungültige Profildatei (Schlüssel 'profiles' fehlt): {profiles_path}")
    return profiles


def _select_profile_name(
    system: SystemInfo,
    profiles: dict[str, dict[str, Any]],
    override: Optional[str],
) -> tuple[str, str]:
    env_override = (override or os.environ.get("DOCU_PROFILE", "")).strip()
    if env_override:
        if env_override not in profiles:
            available = ", ".join(sorted(profiles))
            raise ValueError(
                f"Unbekanntes Profil '{env_override}'. Verfügbar: {available}"
            )
        return (env_override, f"Override über DOCU_PROFILE={env_override}")

    if not system.gpus:
        return ("cpu_fallback", "Keine CUDA-GPU erkannt")

    max_vram = max(gpu.vram_gib for gpu in system.gpus)
    if (
        len(system.gpus) >= 2
        and system.ram_gib >= MIN_RAM_FOR_WORKSTATION_GIB
        and max_vram >= MIN_VRAM_LARGE_GIB
    ):
        return (
            "workstation",
            f"{len(system.gpus)} GPUs (>= {MIN_VRAM_LARGE_GIB:.0f} GiB VRAM) und {system.ram_gib:.1f} GiB RAM",
        )

    if system.ram_gib >= MIN_RAM_FOR_WORKSTATION_GIB and max_vram >= MIN_VRAM_LARGE_GIB:
        return (
            "workstation",
            f"1 GPU mit {max_vram:.1f} GiB VRAM und {system.ram_gib:.1f} GiB RAM",
        )

    return (
        "museum",
        f"{len(system.gpus)} GPU(s), max. {max_vram:.1f} GiB VRAM, {system.ram_gib:.1f} GiB RAM",
    )


def _min_compute_cap(gpus: list[GpuInfo], device_names: list[str]) -> Optional[tuple[int, int]]:
    selected_indices: set[int] = set()
    for name in device_names:
        if name.startswith("cuda:"):
            try:
                selected_indices.add(int(name.split(":", 1)[1]))
            except ValueError:
                continue

    caps = [
        gpu.compute_cap
        for gpu in gpus
        if (not selected_indices or gpu.index in selected_indices) and gpu.compute_cap is not None
    ]
    if not caps or len(caps) < len(selected_indices):
        return None
    return min(caps)


def resolve_profile(
    profiles_path: Path = DEFAULT_PROFILES_PATH,
    override: Optional[str] = None,
) -> ResolvedProfile:
    profiles = _load_profiles_yaml(profiles_path)
    system = detect_system()
    profile_name, reason = _select_profile_name(system, profiles, override)
    raw = profiles[profile_name]
    warnings: list[str] = []

    available_cuda = [f"cuda:{gpu.index}" for gpu in system.gpus]
    configured_devices = list(raw.get("devices") or [])
    devices = [dev for dev in configured_devices if dev in available_cuda]
    if not devices and available_cuda and profile_name != "cpu_fallback":
        devices = [available_cuda[0]]

    if devices:
        interactive_device = (
            raw.get("interactive_device")
            if raw.get("interactive_device") in devices
            else devices[0]
        )
        batch_device = (
            raw.get("batch_device")
            if raw.get("batch_device") in devices
            else devices[-1]
        )
    else:
        interactive_device = "cpu"
        batch_device = "cpu"
        if profile_name != "cpu_fallback":
            warnings.append("Keine CUDA-GPU verfügbar – weiche auf CPU aus.")

    min_cc = _min_compute_cap(system.gpus, devices) if devices else None
    allow_bf16 = bool(raw.get("allow_bf16", False)) and min_cc is not None and min_cc >= (8, 0)
    allow_fp8 = bool(raw.get("allow_fp8", False)) and min_cc is not None and min_cc >= (8, 9)

    dtype = str(raw.get("dtype", "float16"))
    if not devices:
        dtype = "float32"
    elif dtype == "bfloat16" and not allow_bf16:
        warnings.append("bfloat16 auf dieser GPU-Architektur deaktiviert -> nutze float16.")
        dtype = "float16"
    elif dtype == "float8" and not allow_fp8:
        warnings.append("float8 auf dieser GPU-Architektur deaktiviert -> nutze float16.")
        dtype = "float16"

    enable_flux_fill = bool(raw.get("enable_flux_fill", False))
    flux_backend = str(raw.get("flux_backend", "none"))
    if enable_flux_fill and system.ram_gib < MIN_RAM_FOR_FLUX_GIB:
        enable_flux_fill = False
        flux_backend = "none"
        warnings.append(
            f"FLUX.1 Fill deaktiviert: {system.ram_gib:.1f} GiB RAM < {MIN_RAM_FOR_FLUX_GIB:.0f} GiB."
        )

    enable_sdxl_inpaint = bool(raw.get("enable_sdxl_inpaint", False))
    if enable_sdxl_inpaint and (not devices or system.ram_gib < MIN_RAM_FOR_FLUX_GIB):
        enable_sdxl_inpaint = False
        warnings.append(
            f"SDXL Inpainting deaktiviert: erfordert CUDA-GPU und >= {MIN_RAM_FOR_FLUX_GIB:.0f} GiB RAM."
        )

    raw_depth_res = int(raw.get("depth_process_res", 504))
    depth_process_res = max(224, raw_depth_res)
    raw_sam_pref = raw.get("sam_variant_preference") or ["base_plus", "large", "small", "tiny"]
    sam_variant_preference = [str(v).strip().lower() for v in raw_sam_pref if str(v).strip()]
    inpaint_hq_backend = str(raw.get("inpaint_hq_backend", "none")).strip().lower() or "none"

    if 0.0 < system.ram_gib <= 18.0 and system.swap_gib < MIN_SWAP_WARNING_GIB:
        warnings.append(
            f"Nur {system.swap_gib:.1f} GiB Swap bei {system.ram_gib:.1f} GiB RAM – für KI-Peaks sind ~16 GiB Swap ratsam."
        )

    if system.torch.installed and system.torch.arch_list and devices:
        missing_arches = [
            gpu.arch_tag
            for gpu in system.gpus
            if f"cuda:{gpu.index}" in devices
            and gpu.arch_tag is not None
            and gpu.arch_tag not in system.torch.arch_list
        ]
        if missing_arches:
            warnings.append(
                f"Installiertes PyTorch listet fehlende Architektur(en): {', '.join(sorted(set(missing_arches)))}."
            )

    preferred_encoders = list(raw.get("preferred_encoders") or [])
    available_encoders = [enc for enc in preferred_encoders if enc in system.ffmpeg_encoders]
    default_encoder = str(raw.get("default_encoder", "h264_nvenc"))
    fallback_encoder = str(raw.get("fallback_encoder", "libx264"))

    if default_encoder in system.ffmpeg_encoders:
        selected_encoder = default_encoder
    elif fallback_encoder in system.ffmpeg_encoders:
        selected_encoder = fallback_encoder
        if default_encoder != fallback_encoder:
            warnings.append(
                f"Encoder '{default_encoder}' fehlt – nutze Fallback '{fallback_encoder}'."
            )
    elif available_encoders:
        selected_encoder = available_encoders[0]
        warnings.append(
            f"Standard-/Fallback-Encoder fehlen – nutze '{selected_encoder}'."
        )
    else:
        selected_encoder = "none"
        warnings.append("Kein unterstützter FFmpeg-Video-Encoder erkannt.")

    system_dict = {
        "gpus": [
            {
                "index": gpu.index,
                "name": gpu.name,
                "vram_gib": gpu.vram_gib,
                "compute_cap": f"{gpu.compute_cap[0]}.{gpu.compute_cap[1]}"
                if gpu.compute_cap
                else None,
                "arch_tag": gpu.arch_tag,
            }
            for gpu in system.gpus
        ],
        "ram_gib": system.ram_gib,
        "swap_gib": system.swap_gib,
        "ffmpeg_path": system.ffmpeg_path,
        "ffmpeg_encoders": system.ffmpeg_encoders,
        "torch": asdict(system.torch),
    }

    return ResolvedProfile(
        profile_name=profile_name,
        selection_reason=reason,
        execution_mode=str(raw.get("execution_mode", "subprocess")),
        devices=devices,
        interactive_device=interactive_device,
        batch_device=batch_device,
        keep_models_warm=bool(raw.get("keep_models_warm", False)) and bool(devices),
        single_gpu_job_lock=bool(raw.get("single_gpu_job_lock", True)),
        dtype=dtype,
        allow_bf16=allow_bf16,
        allow_fp8=allow_fp8,
        attention_backend=str(raw.get("attention_backend", "sdpa")),
        max_work_px=int(raw.get("max_work_px", 1280)),
        max_stage_px=int(raw.get("max_stage_px", 4096)),
        depth_process_res=depth_process_res,
        sam_variant_preference=sam_variant_preference,
        inpaint_hq_backend=inpaint_hq_backend,
        enable_sdxl_inpaint=enable_sdxl_inpaint,
        enable_sam3=bool(raw.get("enable_sam3", False)),
        enable_flux_fill=enable_flux_fill,
        flux_backend=flux_backend,
        selected_encoder=selected_encoder,
        available_encoders=available_encoders,
        hf_offline=bool(raw.get("hf_offline", True)),
        models_dir=str(raw.get("models_dir", "./models")),
        projects_dir=str(raw.get("projects_dir", "./projects")),
        warnings=warnings,
        system=system_dict,
    )


if __name__ == "__main__":
    profile = resolve_profile()
    print(json.dumps(asdict(profile), indent=2, ensure_ascii=False))
