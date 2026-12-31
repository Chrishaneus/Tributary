export type TeamsChannel = {
  teamId: string;
  channelId: string;
};

export type TeamsMessage = {
  messageId: string;
  /** Known when the message was given as a link. */
  channel?: TeamsChannel;
};
