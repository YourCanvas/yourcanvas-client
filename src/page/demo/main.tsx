import { start } from "../start.tsx";
import { samplePlace } from "./sample.ts";

const query = new URLSearchParams(location.search);
start(samplePlace({ pairing: query.get("pairing") === "1", phone: query.get("phone") === "1" }));
