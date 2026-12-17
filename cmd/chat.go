package cmd

import (
	"context"
	"errors"
	"fmt"
	"io"
	"os"
	"os/signal"
	"path/filepath"
	"strconv"
	"strings"
	"syscall"

	"github.com/Arvintian/chat-agent/pkg/chatbot"
	"github.com/Arvintian/chat-agent/pkg/config"
	"github.com/Arvintian/chat-agent/pkg/logger"
	"github.com/Arvintian/chat-agent/pkg/utils"

	"github.com/cloudwego/eino/components/tool"

	"github.com/Arvintian/readline"
	"github.com/spf13/cobra"
)

var (
	configPath          string
	disableLocalCommand bool
	startAt             string
	once                string
)

// Global variables for chat switching functionality
var (
	availableChats  map[string]config.Chat
	currentChatName string
)

type MultilineState int

const (
	DefaultMaxIterations int = 20
	DefaultMaxRetries    int = 5
)

const (
	MultilineNone MultilineState = iota
	MultilinePrompt
)

// switchChat switches to a new chat session, closing the old one if provided
func switchChat(ctx context.Context, cfg *config.Config, chatName string, debug bool, oldSession *chatbot.ChatSession, sessionID string) (*chatbot.ChatSession, error) {
	if _, ok := cfg.Chats[chatName]; !ok {
		return nil, fmt.Errorf("chat preset does not exist: %s", chatName)
	}

	// Close old session if provided
	if oldSession != nil {
		if err := oldSession.Close(); err != nil {
			fmt.Printf("Error closing previous chat session: %v\n", err)
		}
	}

	return chatbot.InitChatSession(ctx, cfg, chatName, sessionID, debug)
}

// RootCmd represents the base command when called without any subcommands
var RootCmd = &cobra.Command{
	Use:   "chat-agent",
	Short: "Chat Agent CLI tool",
	Long:  `A command line interface for llm agent`,
	RunE: func(cmd *cobra.Command, args []string) error {
		if err := logger.Init(); err != nil {
			return err
		}
		// Load configuration file
		cfg, err := config.LoadConfig(configPath)
		if err != nil {
			return err
		}

		// Store available chats globally
		availableChats = cfg.Chats

		chatName, _ := cmd.Flags().GetString("chat")
		debug, _ := cmd.Flags().GetBool("debug")

		//load default chat
		if chatName == "" {
			for name, item := range cfg.Chats {
				if item.Default {
					chatName = name
					break
				}
			}
		}
		if chatName == "" {
			return fmt.Errorf("Please specify the chat")
		}
		currentChatName = chatName

		// Generate session ID based on current working directory for CLI mode
		cwd, err := os.Getwd()
		if err != nil {
			cwd = "."
		}
		sessionID := filepath.Base(cwd)
		if sessionID == "" || sessionID == "/" {
			sessionID = "cli-root"
		}

		// Initialize chat session
		session, err := chatbot.InitChatSession(cmd.Context(), cfg, chatName, sessionID, debug)
		if err != nil {
			return err
		}
		defer func() {
			if session != nil {
				if err := session.Close(); err != nil {
					fmt.Printf("Error closing session: %v\n", err)
				}
			}
		}()

		// init readline
		placeholder := "Send a message (/h for help)"
		homeDir, err := os.UserHomeDir()
		if err != nil {
			return err
		}
		historyPath := filepath.Join(homeDir, ".chat-agent", "history")
		scanner, err := readline.New(readline.Prompt{
			Prompt:         ">>> ",
			AltPrompt:      "... ",
			Placeholder:    placeholder,
			AltPlaceholder: `Use """ to end multi-line input`,
		}, readline.WithHistoryFile(historyPath))
		if err != nil {
			return err
		}
		scanner.UnsetRawMode()
		fmt.Print(readline.StartBracketedPaste)
		defer fmt.Printf(readline.EndBracketedPaste)

		welcome, _ := cmd.Flags().GetString("welcome")
		fmt.Printf("%s\n", welcome)

		// Display loaded context info if any
		msgCount := session.GetMessageCount()
		if msgCount > 0 {
			fmt.Printf("[Context restored from previous session: %d messages]\n", msgCount)
		}

		// init chatbot with persistence store
		persistenceStore := session.PersistenceStore()
		cb := chatbot.NewChatBot(context.WithValue(cmd.Context(), "debug", debug), session.Agent, session.Manager, scanner, persistenceStore)

		// ignore ctrl+c and break llm generate
		var chatCancel context.CancelFunc = func() {}
		sigChan := make(chan os.Signal, 1)
		signal.Notify(sigChan, syscall.SIGINT, syscall.SIGTERM)
		go func() {
			for {
				<-sigChan
				chatCancel()
			}
		}()

		// start-at: execute a prompt and then continue chat
		chatctx, cancel := context.WithCancel(cmd.Context())
		chatCancel = cancel
		if startAt != "" {
			err = cb.StreamChat(chatctx, startAt)
			if err != nil {
				os.Stderr.WriteString("\nerror: " + err.Error() + "\n")
				return nil
			}
		} else if once != "" {
			// one-time task or chat
			if err := cb.StreamChat(chatctx, once); err != nil {
				os.Stderr.WriteString("\nerror: " + err.Error() + "\n")
				return err
			}
			return nil
		}

		// chat loop
		var sb strings.Builder
		var multiline MultilineState
		for {
			if scanner.Prompt.Placeholder != placeholder {
				scanner.Prompt.Placeholder = placeholder
				scanner.HistoryEnable()
			}
			line, err := scanner.Readline()
			switch {
			case errors.Is(err, io.EOF):
				fmt.Println()
				return nil
			case errors.Is(err, readline.ErrInterrupt):
				if line == "" {
					fmt.Println("\nUse Ctrl + d or /q to exit.")
				}

				scanner.Prompt.UseAlt = false
				sb.Reset()

				continue
			case err != nil:
				return err
			}

			switch {
			case multiline != MultilineNone:
				// check if there's a multiline terminating string
				before, ok := strings.CutSuffix(line, `"""`)
				sb.WriteString(before)
				if !ok {
					fmt.Fprintln(&sb)
					continue
				}
				multiline = MultilineNone
				scanner.Prompt.UseAlt = false
			case strings.HasPrefix(line, `"""`):
				line := strings.TrimPrefix(line, `"""`)
				line, ok := strings.CutSuffix(line, `"""`)
				sb.WriteString(line)
				if !ok {
					// no multiline terminating string; need more input
					fmt.Fprintln(&sb)
					multiline = MultilinePrompt
					scanner.Prompt.UseAlt = true
				}
			case scanner.Pasting:
				fmt.Fprintln(&sb, line)
				continue
			default:
				sb.WriteString(line)
			}

			if sb.Len() > 0 && multiline == MultilineNone {
				chatctx, cancel := context.WithCancel(cmd.Context())
				chatCancel = cancel
				input := strings.TrimSpace(sb.String())
				// exec terminal local start with /t, eg: `/t ls`
				if !disableLocalCommand && strings.HasPrefix(input, "/t ") {
					localcmd := strings.TrimSpace(strings.TrimPrefix(input, "/t"))
					if err := utils.PopenStream(chatctx, localcmd); err != nil {
						os.Stderr.WriteString("exec local cmd error: " + err.Error() + "\n")
					}
					sb.Reset()
					continue
				}
				// switch chat start with /s, eg: `/s code`
				if strings.HasPrefix(input, "/s ") {
					targetName := strings.TrimSpace(strings.TrimPrefix(input, "/s"))
					if targetName == "" {
						printChats()
					} else if newSession, err := switchChat(cmd.Context(), cfg, targetName, debug, session, sessionID); err != nil {
						fmt.Printf("Error switching chat: %v\n", err)
					} else {
						session = newSession
						currentChatName = targetName
						persistenceStore := session.PersistenceStore()
						cb = chatbot.NewChatBot(context.WithValue(cmd.Context(), "debug", debug), session.Agent, session.Manager, scanner, persistenceStore)
						fmt.Printf("Switched to chat: %s\n", targetName)
					}
					sb.Reset()
					continue
				}

				// delete last rounds, eg: `/del` (one round) or `/del 3`
				if input == "/del" || strings.HasPrefix(input, "/del ") {
					n := 1
					if arg := strings.TrimSpace(strings.TrimPrefix(input, "/del")); arg != "" {
						var parseErr error
						n, parseErr = strconv.Atoi(arg)
						if parseErr != nil || n < 1 {
							fmt.Println("Usage: /del [n] (n is a positive integer)")
							sb.Reset()
							continue
						}
					}
					removed := session.Manager.RemoveLastRounds(n)
					if removed == 0 {
						fmt.Println("No message rounds to delete")
					} else {
						fmt.Printf("Deleted %d round(s)\n", removed)
					}
					sb.Reset()
					continue
				}

				switch input {
				case "/help", "/h":
					printHelp()
				case "/clear", "/c":
					session.Clear()
					fmt.Println("The conversation context is cleared")
				case "/redo", "/r":
					lastMsg := session.GetLastUserMessage()
					if lastMsg == "" {
						fmt.Println("No previous user message to redo")
					} else {
						session.RemoveLastRound()
						fmt.Printf("Redoing last message: %s\n", lastMsg)
						chatctx, cancel := context.WithCancel(cmd.Context())
						chatCancel = cancel
						err = cb.StreamChat(chatctx, lastMsg)
						session, cb = handleStreamError(err, cmd.Context(), cfg, debug, session, sessionID, scanner, cb)
					}
				case "/keep", "/k":
					if err := session.OnKeep(); err != nil {
						fmt.Printf("Error executing keep hook: %v\n", err)
					} else {
						fmt.Println("Session keep hook executed successfully")
					}
				case "/compact", "/cc":
					rounds, err := session.Manager.CompressNow(cmd.Context())
					if err != nil {
						fmt.Printf("Compression failed: %v\n", err)
					} else {
						fmt.Printf("Compressed %d rounds into a summary\n", rounds)
					}
				case "/history", "/i":
					os.Stdout.WriteString(session.Manager.GetSummary())
					fmt.Println()
				case "/debug-context":
					for _, msg := range session.Manager.GetMessages() {
						fmt.Println(msg)
						fmt.Println("===")
					}
				case "/tools", "/l":
					printTools(session.Tools)
				case "/chat":
					printChats()
				case "/quit", "/exit", "/bye", "/q":
					os.Stdout.WriteString("bye!\n")
					return nil
				default:
					err = cb.StreamChat(chatctx, input)
					session, cb = handleStreamError(err, cmd.Context(), cfg, debug, session, sessionID, scanner, cb)
				}
				sb.Reset()
			}
		}
	},
}

func printHelp() {
	fmt.Println("Available commands:")
	fmt.Println("  /help    or /h   - Show this help message")
	fmt.Println("  /history or /i   - Get conversation history")
	fmt.Println("  /clear   or /c   - Clear conversation context")
	fmt.Println("  /compact or /cc  - Compress conversation history into a summary")
	fmt.Println("  /redo    or /r   - Redo last round")
	fmt.Println("  /del [n]         - Delete last n round(s) (default 1)")
	fmt.Println("  /keep    or /k   - Execute session keep hook")
	fmt.Println("  /tools   or /l   - List the loaded tools")
	fmt.Println("  /chat            - List available chats")
	fmt.Println("  /s <name>        - Switch to another chat directly")
	if !disableLocalCommand {
		fmt.Println("  /t <cmd>         - Execute local command")
	}
	fmt.Println("  /exit    or /q   - Exit program")
}

func printTools(tools []tool.BaseTool) {
	for _, item := range tools {
		info, err := item.Info(context.TODO())
		if err != nil || info == nil {
			if err != nil {
				fmt.Printf("Get tool info error %v\n", err)
			}
			continue
		}
		fmt.Printf("(%s) %s", info.Name, info.Desc)
		if !strings.HasSuffix(info.Desc, "\n") {
			fmt.Print("\n")
		}
	}
}

// printChats prints the list of available chats
func printChats() {
	fmt.Println("Available chats:")
	for name, preset := range availableChats {
		marker := ""
		if name == currentChatName {
			marker = " (current)"
		}
		fmt.Printf("  - %s%s\n", name, marker)
		if preset.Desc != "" {
			fmt.Printf("    Description: %s\n", preset.Desc)
		}
		if preset.Model != "" {
			fmt.Printf("    Model: %s\n", preset.Model)
		}
	}
}

// recoverSessionAfterMCPError attempts to reinitialize the session after an MCP transport error.
// Returns the new session and chatbot if recovery succeeded, or the originals if not.
func recoverSessionAfterMCPError(ctx context.Context, cfg *config.Config, debug bool, session *chatbot.ChatSession, sessionID string, scanner *readline.Instance, cb chatbot.ChatBot) (*chatbot.ChatSession, chatbot.ChatBot) {
	if newSession, err := switchChat(ctx, cfg, currentChatName, debug, session, sessionID); err != nil {
		fmt.Printf("Error reinit chat: %v\n", err)
	} else {
		session.Manager.SetChatModel(newSession.Manager.GetChatModel())
		newSession.Manager = session.Manager
		persistenceStore := newSession.PersistenceStore()
		newCB := chatbot.NewChatBot(context.WithValue(ctx, "debug", debug), newSession.Agent, newSession.Manager, scanner, persistenceStore)
		fmt.Printf("Reinit chat session for refresh mcp client: %v\n", currentChatName)
		return newSession, newCB
	}
	return session, cb
}

// handleStreamError processes a StreamChat error, printing it and triggering MCP recovery if needed.
// Returns the (possibly new) session and chatbot.
func handleStreamError(err error, ctx context.Context, cfg *config.Config, debug bool, session *chatbot.ChatSession, sessionID string, scanner *readline.Instance, cb chatbot.ChatBot) (*chatbot.ChatSession, chatbot.ChatBot) {
	if err == nil {
		return session, cb
	}
	os.Stderr.WriteString("\nerror: " + err.Error() + "\n")
	if strings.Contains(err.Error(), "failed to call mcp tool") && strings.Contains(err.Error(), "transport error") {
		return recoverSessionAfterMCPError(ctx, cfg, debug, session, sessionID, scanner, cb)
	}
	return session, cb
}

func Execute() {
	if err := RootCmd.Execute(); err != nil {
		fmt.Println(err)
		os.Exit(1)
	}
}

func init() {
	// Get user home directory
	homeDir, err := os.UserHomeDir()
	if err != nil {
		homeDir = "."
	}
	defaultConfigPath := filepath.Join(homeDir, ".chat-agent", "config.yml")

	// Add global parameters
	RootCmd.PersistentFlags().StringVarP(&configPath, "config", "f", defaultConfigPath, "Configuration file path")
	RootCmd.PersistentFlags().BoolP("debug", "", false, "Enable debug mode")
	RootCmd.Flags().StringP("chat", "c", "", "Specify chat preset name (from config file chats)")
	RootCmd.PersistentFlags().StringP("welcome", "w", "Welcome to Chat-Agent", "Specify chat welcome message")
	RootCmd.Flags().StringVarP(&once, "once", "", "", "Prompt for one-time task")
	RootCmd.Flags().StringVarP(&startAt, "start-at", "", "", "Prompt for task and start chat")
	RootCmd.Flags().BoolVar(&disableLocalCommand, "disable-local-command", false, "Disable exec local command")
}
