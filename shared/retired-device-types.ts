export type CompanionEndpointKind = "hosted" | "lan" | "bonjour";

export interface CompanionEndpoint {
  url: string;
  kind: CompanionEndpointKind;
  priority: number;
}

export interface PairingE2EDescriptor {
  v: 1;
  k: string;
  h?: string;
  r?: string[];
}


export type LegacyPhoneApps = Partial<Record<"calendar" | "reminders" | "contacts" | "location" | "home" | "messages", "read" | "write">>;
