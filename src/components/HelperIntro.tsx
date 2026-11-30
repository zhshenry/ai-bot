

import { type Message } from "@/state/store";

import { SimpleHelperIntro } from "./SimpleHelperIntro";

interface IntroProps {
  botId: string;
  message: Message;
  answered: boolean;
}

export function HelperIntro(props: IntroProps) {
  return <SimpleHelperIntro {...props} />;
}
