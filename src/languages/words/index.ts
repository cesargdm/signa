import { animals } from "./animals";
import { getCdmx } from "./cdmx";
import { family } from "./family";
import { food } from "./food";
import { house } from "./house";
import { getManos } from "./manos";
import { other } from "./other";
import { school } from "./school";

export const eagerGroups = { food, animals, house, family, school, other };

export const groups = {
  ...eagerGroups,
  get manos() {
    return getManos();
  },
  get cdmx() {
    return getCdmx();
  },
};
