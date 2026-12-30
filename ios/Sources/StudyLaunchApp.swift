import SwiftUI

@main
struct StudyLaunchApp: App {
    var body: some Scene {
        WindowGroup {
            ContentView()
        }
    }
}

struct ContentView: View {
    private static let defaultUrl: String = {
        if let configured = Bundle.main.object(forInfoDictionaryKey: "STUDYLAUNCH_URL") as? String,
           !configured.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
            return configured.trimmingCharacters(in: .whitespacesAndNewlines)
        }
        return "https://example.com"
    }()

    @AppStorage("studylaunch_custom_url") private var savedUrl: String = ContentView.defaultUrl
    @State private var showUrlSheet = false
    @State private var draftUrl = ""
    @State private var loadError: String?

    var body: some View {
        ZStack {
            Color(red: 0.96, green: 0.96, blue: 0.97)
                .ignoresSafeArea()

            if let url = URL(string: savedUrl), url.scheme?.hasPrefix("http") == true {
                StudyLaunchWebView(url: url, loadError: $loadError)
                    .ignoresSafeArea(.container, edges: .bottom)
            } else {
                VStack(spacing: 14) {
                    Text("请配置 StudyLaunch 网址")
                        .font(.headline)
                    Button("设置服务器地址") {
                        draftUrl = savedUrl
                        showUrlSheet = true
                    }
                    .buttonStyle(.borderedProminent)
                }
                .padding()
            }

            if let err = loadError {
                VStack(spacing: 12) {
                    Text("页面加载失败")
                        .font(.headline)
                    Text(err)
                        .font(.caption)
                        .foregroundStyle(.secondary)
                        .multilineTextAlignment(.center)
                    HStack(spacing: 12) {
                        Button("修改网址") {
                            draftUrl = savedUrl
                            showUrlSheet = true
                        }
                        .buttonStyle(.bordered)
                        Button("重试") {
                            loadError = nil
                        }
                        .buttonStyle(.borderedProminent)
                    }
                }
                .padding(20)
                .background(.ultraThinMaterial, in: RoundedRectangle(cornerRadius: 20))
                .padding(24)
            }
        }
        .sheet(isPresented: $showUrlSheet) {
            NavigationView {
                Form {
                    Section(header: Text("StudyLaunch 线上地址")) {
                        TextField("https://...", text: $draftUrl)
                            .keyboardType(.URL)
                            .autocapitalization(.none)
                            .disableAutocorrection(true)
                    }
                }
                .navigationTitle("服务器设置")
                .toolbar {
                    ToolbarItem(placement: .cancellationAction) {
                        Button("取消") { showUrlSheet = false }
                    }
                    ToolbarItem(placement: .confirmationAction) {
                        Button("保存") {
                            let trimmed = draftUrl.trimmingCharacters(in: .whitespacesAndNewlines)
                            if !trimmed.isEmpty {
                                savedUrl = trimmed
                                loadError = nil
                            }
                            showUrlSheet = false
                        }
                    }
                }
            }
        }
    }
}
