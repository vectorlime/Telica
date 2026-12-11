// All dictionaries of the interface, one file per area of the app. See src/i18n.ts.
import device from "./device";
import guide from "./guide";
import main from "./main";
import panel from "./panel";
import theme from "./theme";

/** Russian text → [English, Kazakh]. */
export type Dict = Record<string, readonly [string, string]>;

export const DICT = { ...main, ...panel, ...theme, ...device, ...guide };
