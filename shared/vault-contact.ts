import { z } from "zod";

export const COUNTRY_CODES = "AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV BW BY BZ CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU ID IE IL IM IN IO IQ IR IS IT JE JM JO JP KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TF TG TH TJ TK TL TM TN TO TR TT TV TW TZ UA UG UM US UY UZ VA VC VE VG VI VN VU WF WS YE YT ZA ZM ZW".split(" ");
export const CONTACT_LIMIT = 10;
const line = (max: number) => z.string().trim().max(max).regex(/^[^\p{Cc}\p{Bidi_Control}\p{Zl}\p{Zp}]*$/u);
export const contactFields = z.strictObject({
  name: line(100), address: line(240), address2: line(240), city: line(100), region: line(100),
  country: z.string().refine(code => !code || COUNTRY_CODES.includes(code)), postalCode: line(32),
  phones: z.array(line(50).regex(/\d/u)).max(CONTACT_LIMIT),
  emails: z.array(line(254).regex(/^[^\s@]+@[^\s@]+$/u)).max(CONTACT_LIMIT),
  label: line(64), hint: line(240),
});

export type ContactFields = z.infer<typeof contactFields>;
export type VaultContact = ContactFields & { id: string; revision: string };
export type ContactSummary = Pick<VaultContact, "id" | "name" | "label"> & { phoneEnd?: string; emailDomain?: string };
