import { conversation } from "./conversation";
import { phrases } from "./phrases";
import { animals } from "./animals";
import { getCdmx } from "./cdmx";
import { family } from "./family";
import { food } from "./food";
import { house } from "./house";
import { getManos } from "./manos";
import { numbers } from "./numbers";
import { other } from "./other";
import { school } from "./school";

export const eagerGroups = { food, animals, house, family, school, other, phrases, conversation, numbers };

export const groups = {
  ...eagerGroups,
  get manos() {
    return getManos();
  },
  get cdmx() {
    return getCdmx();
  },
};
