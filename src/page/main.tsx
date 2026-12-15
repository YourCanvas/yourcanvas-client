import { here } from "../lib/connect.ts";
import { keepPageLog } from "../lib/page-log.ts";
import { start } from "./start.tsx";

keepPageLog();

start(here());
