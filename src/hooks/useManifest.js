import useDataFile from "./useDataFile";
import { FILES, PARSE } from "../utils/dataContract";

/** The data job's manifest (dataContract.readManifest), or null until it loads or when it is missing. */
export function useManifest() {
  return useDataFile(FILES.manifest, PARSE.manifest).rows;
}
