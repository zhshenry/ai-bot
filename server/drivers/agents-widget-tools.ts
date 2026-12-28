// The chat-widget tool of the agents catalog: definitions only, sent to the model on every turn.
const WIDGET_FORMAT =
  "`widget` is one JSON tree. The root is {type:\"Card\"|\"ListView\", title?, caption?, children:[...], confirm?:{label,action}, cancel?:{label,action}}. Layout/content nodes: Row, Col, Box, Spacer, Divider, Text, Title, Caption, Markdown, Badge{label,color}, Icon{name}, Image{src}, Progress{value 0-1}, Chart{data,series:[{type,dataKey}],xAxis}, Button{label,onClickAction}, Form{onSubmitAction,children}. Every field has a name and a short label. RadioGroup options are [{label,value}]. A selectable ListView has a name and ListViewItem rows with value and children. An action is {type,payload?}; {type:\"open_url\",payload:{url}} opens a link. Labels are plain words, no emoji. A confirmed answer arrives as their next message; if they type something else instead, that is their answer. Never wait for it. Call again with its widget_id to replace it in place, until it is answered. At most 8 rows. Keep the widget under 32000 characters, and each action payload at most 2000 characters of JSON. Never ask for passwords here. In rooms it is view-only: ask in text there.";

export const INTERACTIVE_WIDGET_DESCRIPTION =
  "Collect a submitted answer in chat. Use one RadioGroup for a single choice or one separate Checkbox with a distinct name and label per option for multiple choices. For text use Input or Textarea. DatePicker uses YYYY-MM-DD, TimePicker HH:MM. Include a root confirm with an action, for example confirm:{label:\"Submit\",action:{type:\"answer\"}}. Up to six choices. For a local calculation, comparison or filter use aibot-ui in the reply. For a simple yes or no ask in text. " + WIDGET_FORMAT;

export const WIDGET_TOOL_DEFINITIONS = [
  {
    name: "show_widget",
    description:
      "Show a response card in this chat. Use two answer layouts: a choice card or an input card. A choice card uses RadioGroup for one answer, Checkbox fields for several answers, or a named ListView for options with descriptions; DayPicker is the compact weekday multiselect. An input card uses one growing text field (Input or Textarea), with DatePicker (YYYY-MM-DD) and TimePicker (HH:MM) as fields when exact dates or times are needed. Put confirm and optional cancel actions on the root; the person selects or writes first, then submits. Use RadioGroup instead of Select or reply-option Button rows. Buttons are for operations such as opening a link. Ask only what you cannot find or sensibly default, one question per card, at most six choices. A yes or no needs none: ask it in your message. Data and results go in a markdown table in your message instead. " + WIDGET_FORMAT,
    inputSchema: {
      type: "object",
      additionalProperties: false,
      properties: {
        widget: { type: "object", additionalProperties: true },
        fallback_text: { type: "string", description: "Optional plain text for clients without widgets." },
        widget_id: { type: "string", description: "Only to replace a widget you showed." },
      },
      required: ["widget"],
    },
  },
];
