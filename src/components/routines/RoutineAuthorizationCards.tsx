import { useStoreSelector } from "@/state/store-select";
import { RoutineAuthorization } from "./RoutineAuthorization";

export function RoutineAuthorizationCards({ botId, threadId, main }: { botId: string; threadId: string; main: boolean }) {
  const tasks = useStoreSelector(state => state.routines);
  return tasks?.filter(task => task.botId === botId && task.authorizationRequest &&
    (main || task.authorizationRequest.threadId === threadId)).map(task =>
    <RoutineAuthorization key={task.authorizationRequest!.id} routine={task} shownPrompt="" />);
}
