"""Write the API schema to a file. The TypeScript client is generated from it."""

import json
import sys
from pathlib import Path

from budget_api.main import app

if __name__ == "__main__":
    Path(sys.argv[1]).write_text(json.dumps(app.openapi(), indent=2, sort_keys=True) + "\n")
