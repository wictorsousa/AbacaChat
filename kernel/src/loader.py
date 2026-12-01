import sys
from importlib.util import module_from_spec, spec_from_file_location
from pathlib import Path
from types import ModuleType


def load_module(path: Path, name: str) -> ModuleType:
    spec = spec_from_file_location(name, path)

    if spec is None or spec.loader is None:
        raise RuntimeError(f"Nao foi possivel carregar {path}")

    module = module_from_spec(spec)
    sys.modules[name] = module
    spec.loader.exec_module(module)
    return module
