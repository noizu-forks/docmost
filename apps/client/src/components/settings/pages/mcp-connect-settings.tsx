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

export default function McpConnectSettings() {
  const { t } = useTranslation();
  const mcpUrl = `${getAppUrl()}/mcp`;

  const claudeCode = `claude mcp add --transport http docmost ${mcpUrl}`;
  const claudeCodeScoped = `claude mcp add --transport http --scope user docmost ${mcpUrl}`;
  const desktopConfig = JSON.stringify(
    {
      mcpServers: {
        docmost: {
          command: "npx",
          args: ["-y", "mcp-remote", mcpUrl],
        },
      },
    },
    null,
    2,
  );

  return (
    <>
      <DocumentTitle title={t("Connect AI (MCP)")} />
      <SettingsTitle title={t("Connect AI (MCP)")} />

      <Stack gap="lg">
        <Text size="sm" c="dimmed">
          {t(
            "Connect an AI assistant such as Claude to this workspace over MCP. You sign in with your normal Docmost account in the browser; the assistant then works as you, with exactly your permissions. No tokens to copy.",
          )}
        </Text>

        <Divider />

        <div>
          <Title order={3} size="h4" mb="xs">
            {t("Endpoint")}
          </Title>
          <CommandWithCopy command={mcpUrl} />
        </div>

        <div>
          <Title order={3} size="h4" mb="xs">
            {t("Claude Code")}
          </Title>
          <List size="sm" type="ordered" spacing="md">
            <List.Item>
              {t("Add the server:")}
              <CommandWithCopy command={claudeCode} />
              <Text size="xs" c="dimmed" mt={4}>
                {t("Add --scope user to make it available in every project:")}{" "}
                <Code>{claudeCodeScoped}</Code>
              </Text>
            </List.Item>
            <List.Item>
              {t("Start Claude Code, run")} <Code>/mcp</Code>{" "}
              {t("and choose")} <Code>docmost</Code> →{" "}
              <Code>Authenticate</Code>.
            </List.Item>
            <List.Item>
              {t(
                "Your browser opens. Sign in to Docmost if asked, then click Allow. You are returned to Claude Code, connected.",
              )}
            </List.Item>
          </List>
        </div>

        <div>
          <Title order={3} size="h4" mb="xs">
            {t("Claude Desktop and other clients")}
          </Title>
          <Text size="sm" c="dimmed">
            {t(
              "Clients that only speak stdio can use the mcp-remote bridge, which performs the same browser sign-in. Add this to claude_desktop_config.json (Settings → Developer → Edit Config), then restart the app:",
            )}
          </Text>
          <CommandWithCopy command={desktopConfig} />
          <Text size="sm" c="dimmed" mt="xs">
            {t(
              "Clients with native remote-MCP support (Cursor, VS Code, and others) only need the endpoint URL above and the transport set to HTTP / streamable HTTP.",
            )}
          </Text>
        </div>

        <Alert icon={<IconInfoCircle size={16} />} color="blue" variant="light">
          <Stack gap={4}>
            <Text size="sm" fw={500}>
              {t("Things to know")}
            </Text>
            <List size="sm" spacing={4}>
              <List.Item>
                {t(
                  "Writes are enabled: connected assistants can create, edit, delete and share pages you can edit. Use a read-only space or a separate account if that is not what you want.",
                )}
              </List.Item>
              <List.Item>
                {t(
                  "Access is limited to your own spaces and permissions, and disabled accounts lose access immediately.",
                )}
              </List.Item>
              <List.Item>
                {t(
                  "This site only accepts connections from approved networks. Connect from the office, the VPN, or another allowed address.",
                )}
              </List.Item>
            </List>
          </Stack>
        </Alert>

        <div>
          <Title order={3} size="h4" mb="xs">
            {t("Disconnecting")}
          </Title>
          <List size="sm" spacing={4}>
            <List.Item>
              {t("Claude Code: run")} <Code>claude mcp remove docmost</Code>{" "}
              {t("or use")} <Code>/mcp</Code> → <Code>Clear authentication</Code>.
            </List.Item>
            <List.Item>
              {t(
                "Access tokens last one hour; the sign-in is renewed automatically for up to 30 days of use. To cut off every connected assistant immediately, ask a workspace admin to rotate the server's APP_SECRET (this also signs everyone out of Docmost).",
              )}
            </List.Item>
          </List>
        </div>

        <Text size="sm" c="dimmed">
          {t("Looking for the tool list, VFS mount or API-key access?")}{" "}
          <Anchor href="/settings/mcp-vfs" size="sm">
            {t("MCP Service & VFS")}
          </Anchor>{" "}
          {t("(admins).")}
        </Text>
      </Stack>
    </>
  );
}
