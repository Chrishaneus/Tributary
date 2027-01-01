/** The parts of Messenger's webhook calls that are read. */
export interface MessengerNotification {
  object?: string;
  entry?: {
    messaging?: {
      sender?: { id?: string };
      recipient?: { id?: string };
      /** In milliseconds since 1970. */
      timestamp?: number;
      message?: {
        mid?: string;
        text?: string;
        /** Set on what the Page itself wrote. */
        is_echo?: boolean;
      };
    }[];
  }[];
}

/** The parts of Viber's callbacks that are read. */
export interface ViberCallback {
  event?: string;
  /** In milliseconds since 1970. */
  timestamp?: number;
  message_token?: string;
  sender?: {
    id?: string;
    name?: string;
  };
  message?: { text?: string };
}

/** A message in one of WhatsApp's webhook calls. */
export interface WhatsAppMessage {
  id: string;
  /** The sender's number; missing when they hide it behind a username. */
  from?: string;
  /** The sender's id for this business. */
  from_user_id?: string;
  /** In seconds since 1970. */
  timestamp: string;
  text?: { body?: string };
  image?: { caption?: string };
  video?: { caption?: string };
  document?: { caption?: string };
  button?: { text?: string };
  interactive?: {
    button_reply?: { title?: string };
    list_reply?: { title?: string };
  };
}

/** Who wrote a message, in one of WhatsApp's webhook calls. */
export interface WhatsAppContact {
  wa_id?: string;
  user_id?: string;
  profile?: { name?: string };
}

/** The parts of WhatsApp's webhook calls that are read. */
export interface WhatsAppNotification {
  object?: string;
  entry?: {
    changes?: {
      field?: string;
      value?: {
        metadata?: { phone_number_id?: string };
        contacts?: WhatsAppContact[];
        messages?: WhatsAppMessage[];
      };
    }[];
  }[];
}
