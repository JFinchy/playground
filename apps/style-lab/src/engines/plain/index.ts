import "../reset.css";
import "./styles.css";
import { spec, type ClassMap } from "../../spec";

/** A global stylesheet: the class name is the slot name. */
export const classes = Object.fromEntries(Object.keys(spec).map((slot) => [slot, slot])) as ClassMap;
