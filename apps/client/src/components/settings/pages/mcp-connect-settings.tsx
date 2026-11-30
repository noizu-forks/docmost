// Fork addition (feat/mcp-oauth). Not an upstream file.
//
// "Connect AI (MCP)" — per-user setup page: how to connect Claude Code,
// Claude Desktop and other MCP clients to this workspace's /mcp endpoint.
import React from "react";
import {
  ActionIcon,
  Alert,
  Anchor,
  Code,
  Divider,
  Group,
  List,
  Stack,
  Text,
  Title,
  Tooltip,
} from "@mantine/core";
import { useTranslation } from "react-i18next";
import { IconCheck, IconCopy, IconInfoCircle } from "@tabler/icons-react";
import SettingsTitle from "@/components/settings/settings-title.tsx";
import { CopyButton } from "@/components/common/copy-button.tsx";
import { DocumentTitle } from "@/components/ui/document-title.tsx";
import { getAppUrl } from "@/lib/config.ts";

function CommandWithCopy({ command }: { command: string }) {
  const { t } = useTranslation();
  return (
    <Group gap="xs" align="flex-start" wrap="nowrap" mt={4}>
      <Code block style={{ flex: 1 }}>
        {command}
      </Code>
      <CopyButton value={command} timeout={2000}>
        {({ copied, copy }) => (
          <Tooltip
            label={copied ? t("Copied") : t("Copy")}
            withArrow
            position="right"
          >
            <ActionIcon
              color={copied ? "teal" : "gray"}
              variant="subtle"
              onClick={copy}
              aria-label={t("Copy")}
            >
              {copied ? <IconCheck size={16} /> : <IconCopy size={16} />}
            </ActionIcon>
          </Tooltip>
        )}
      </CopyButton>
    </Group>
  );
}

type ClientGuide = {
  name: string;
  add: string;
  authenticate: React.ReactNode;
  config?: { label: string; snippet: string };
};

export default function McpConnectSettings() {
  const { t } = useTranslation();
  const mcpUrl = `${getAppUrl()}/mcp`;

  const clients: ClientGuide[] = [
    {
      name: "Claude Code",
      add: `claude mcp add --transport http --scope user docmost ${mcpUrl}`,
      authenticate: (
        <>
          {t("Start Claude Code, run")} <Code>/mcp</Code> {t("and choose")}{" "}
          <Code>docmost</Code> → <Code>Authenticate</Code>. {t("From a shell:")}{" "}
          <Code>claude mcp login docmost</Code>.
        </>
      ),
    },
    {
      name: "OpenAI Codex CLI",
      add: `codex mcp add docmost --url ${mcpUrl}`,
      authenticate: (
        <>
          <Code>codex mcp login docmost</Code>{" "}
          {t("(add --no-browser on a machine without a browser).")}
        </>
      ),
      config: {
        label: "~/.codex/config.toml",
        snippet: `[mcp_servers.docmost]\nurl = "${mcpUrl}"`,
      },
    },
    {
      name: "Google Gemini CLI",
      add: `gemini mcp add --transport http --scope user docmost ${mcpUrl}`,
      authenticate: (
        <>
          {t("Inside Gemini CLI run")} <Code>/mcp auth docmost</Code>.
        </>
      ),
      config: {
        label: "~/.gemini/settings.json",
        snippet: JSON.stringify(
          { mcpServers: { docmost: { httpUrl: mcpUrl } } },
          null,
          2,
        ),
      },
    },
    {
      name: "xAI Grok CLI",
      add: `grok mcp add --transport http docmost ${mcpUrl}`,
      authenticate: (
        <>
          {t("The sign-in starts the first time the server is used. Or open")}{" "}
          <Code>/mcps</Code> {t("in Grok, select docmost and press")}{" "}
          <Code>i</Code>.
        </>
      ),
      config: {
        label: "~/.grok/config.toml",
        snippet: `[mcp_servers.docmost]\nurl = "${mcpUrl}"`,
      },
    },
  ];

  return (
    <>
      <DocumentTitle title={t("Connect AI (MCP)")} />
      <SettingsTitle title={t("Connect AI (MCP)")} />

      <Stack gap="lg">
        <Text size="sm" c="dimmed">
          {t(
            "Connect an AI assistant to this workspace over MCP. There is no API key or token to copy: the first time a client connects, your browser opens, you sign in to Docmost and click Allow. The assistant then works as you, with exactly your permissions.",
          )}
        </Text>

        <div>
          <Title order={3} size="h4" mb="xs">
            {t("Endpoint")}
          </Title>
          <CommandWithCopy command={mcpUrl} />
        </div>

        <Divider />

        {clients.map((c) => (
          <div key={c.name}>
            <Title order={3} size="h4" mb="xs">
              {c.name}
            </Title>
            <List size="sm" type="ordered" spacing="md">
              <List.Item>
                {t("Add the server:")}
                <CommandWithCopy command={c.add} />
              </List.Item>
              <List.Item>
                {t("Sign in:")} {c.authenticate}{" "}
                {t(
                  "Your browser opens; sign in to Docmost if asked, then click Allow.",
                )}
              </List.Item>
            </List>
            {c.config && (
              <Text size="xs" c="dimmed" mt="xs">
                {t("Or add it by hand to")} <Code>{c.config.label}</Code>:
                <CommandWithCopy command={c.config.snippet} />
              </Text>
            )}
          </div>
        ))}

        <Divider />

        <div>
          <Title order={3} size="h4" mb="xs">
            {t("Claude Desktop")}
          </Title>
          <Text size="sm" c="dimmed">
            {t(
              "Claude Desktop reaches remote servers through the mcp-remote bridge, which performs the same browser sign-in. Add this to claude_desktop_config.json (Settings → Developer → Edit Config) and restart the app:",
            )}
          </Text>
          <CommandWithCopy
            command={JSON.stringify(
              {
                mcpServers: {
                  docmost: { command: "npx", args: ["-y", "mcp-remote", mcpUrl] },
                },
              },
              null,
              2,
            )}
          />
        </div>

        <Alert icon={<IconInfoCircle size={16} />} color="blue" variant="light">
          <Stack gap={4}>
            <Text size="sm" fw={500}>
              {t("Things to know")}
            </Text>
            <List size="sm" spacing={4}>
              <List.Item>
                {t(
                  "Writes are enabled: connected assistants can create, edit, delete and share pages you can edit.",
                )}
              </List.Item>
              <List.Item>
                {t(
                  "The CLI must be able to open a browser on the same machine to receive the sign-in callback (localhost). Over SSH, use the --no-browser or paste-the-URL option your client offers.",
                )}
              </List.Item>
              <List.Item>
                {t(
                  "This site only accepts connections from approved networks. Connect from the office, the VPN, or another allowed address.",
                )}
              </List.Item>
              <List.Item>
                {t(
                  "Docmost API keys are not accepted by the MCP endpoint; sign-in is the only method.",
                )}
              </List.Item>
            </List>
          </Stack>
        </Alert>

        <div>
          <Title order={3} size="h4" mb="xs">
            {t("Disconnecting")}
          </Title>
          <Text size="sm" c="dimmed">
            {t(
              "Remove the server in your client (for example claude mcp remove docmost). Access tokens last one hour and renew automatically for up to 30 days of use. To cut off every connected assistant immediately, ask a workspace admin to rotate the server's APP_SECRET (this also signs everyone out of Docmost).",
            )}
          </Text>
        </div>

        <Text size="sm" c="dimmed">
          {t("Looking for the tool list or VFS mount?")}{" "}
          <Anchor href="/settings/mcp-vfs" size="sm">
            {t("MCP Service & VFS")}
          </Anchor>{" "}
          {t("(admins).")}
        </Text>
      </Stack>
    </>
  );
}
