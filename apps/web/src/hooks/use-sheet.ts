import { useState } from "react";

/**
 * State for a sheet that edits different items. The item stays while the sheet slides
 * away, and `key` changes with every opening so each starts with a fresh form.
 */
export function useSheet<Item>() {
  const [state, setState] = useState<{ open: boolean; key: number; item?: Item }>({
    open: false,
    key: 0,
  });
  return {
    ...state,
    show: (item?: Item) => setState(({ key }) => ({ open: true, key: key + 1, item })),
    close: () => setState((current) => ({ ...current, open: false })),
  };
}
