// Reel Studio — Android app for reviewing, approving, rejecting and publishing reels.
// The studio PC is the server; this app opens its phone feed (<server>/m) full screen.
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:webview_flutter/webview_flutter.dart';
import 'package:webview_flutter_android/webview_flutter_android.dart';

void main() {
  WidgetsFlutterBinding.ensureInitialized();
  SystemChrome.setPreferredOrientations([DeviceOrientation.portraitUp]);
  SystemChrome.setSystemUIOverlayStyle(const SystemUiOverlayStyle(
    statusBarColor: Colors.black, systemNavigationBarColor: Colors.black,
    statusBarIconBrightness: Brightness.light));
  runApp(const ReelStudioApp());
}

const kAccent = Color(0xFF8B5CF6);

class ReelStudioApp extends StatelessWidget {
  const ReelStudioApp({super.key});
  @override
  Widget build(BuildContext context) => MaterialApp(
        title: 'Reel Studio',
        debugShowCheckedModeBanner: false,
        theme: ThemeData(brightness: Brightness.dark, colorSchemeSeed: kAccent, scaffoldBackgroundColor: Colors.black, useMaterial3: true),
        home: const Start(),
      );
}

/// Decides between the setup screen (no server saved yet) and the feed.
class Start extends StatefulWidget {
  const Start({super.key});
  @override
  State<Start> createState() => _StartState();
}

class _StartState extends State<Start> {
  String? server;
  bool loaded = false;

  @override
  void initState() {
    super.initState();
    SharedPreferences.getInstance().then((p) => setState(() { server = p.getString('server'); loaded = true; }));
  }

  Future<void> save(String url) async {
    (await SharedPreferences.getInstance()).setString('server', url);
    setState(() => server = url);
  }

  @override
  Widget build(BuildContext context) {
    if (!loaded) return const Scaffold(body: Center(child: CircularProgressIndicator()));
    if (server == null || server!.isEmpty) return Setup(onSave: save);
    return Feed(server: server!, onChangeServer: () => setState(() => server = null));
  }
}

String normalise(String input) {
  var s = input.trim();
  if (s.isEmpty) return s;
  if (!s.startsWith('http://') && !s.startsWith('https://')) s = 'https://$s';
  while (s.endsWith('/')) { s = s.substring(0, s.length - 1); }
  if (s.endsWith('/m')) s = s.substring(0, s.length - 2);
  return s;
}

class Setup extends StatefulWidget {
  final Future<void> Function(String) onSave;
  const Setup({super.key, required this.onSave});
  @override
  State<Setup> createState() => _SetupState();
}

class _SetupState extends State<Setup> {
  final ctrl = TextEditingController();
  String? error;

  void submit() {
    final url = normalise(ctrl.text);
    final u = Uri.tryParse(url);
    if (u == null || u.host.isEmpty) { setState(() => error = 'Enter your studio address, e.g. https://studio.example.com'); return; }
    widget.onSave(url);
  }

  @override
  Widget build(BuildContext context) => Scaffold(
        body: SafeArea(
          child: Padding(
            padding: const EdgeInsets.all(24),
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, mainAxisAlignment: MainAxisAlignment.center, children: [
              Container(width: 56, height: 56, decoration: BoxDecoration(borderRadius: BorderRadius.circular(16),
                  gradient: const LinearGradient(colors: [kAccent, Color(0xFFEC4899)])),
                  child: const Icon(Icons.play_arrow_rounded, size: 36)),
              const SizedBox(height: 20),
              const Text('Reel Studio', style: TextStyle(fontSize: 28, fontWeight: FontWeight.w800)),
              const SizedBox(height: 6),
              const Text('Connect to the studio running on your computer.', style: TextStyle(color: Colors.white70)),
              const SizedBox(height: 28),
              TextField(
                controller: ctrl, keyboardType: TextInputType.url, autocorrect: false,
                decoration: InputDecoration(labelText: 'Studio address', hintText: 'https://studio.example.com', errorText: error,
                    border: OutlineInputBorder(borderRadius: BorderRadius.circular(12))),
                onSubmitted: (_) => submit(),
              ),
              const SizedBox(height: 16),
              SizedBox(width: double.infinity, child: FilledButton(onPressed: submit,
                  style: FilledButton.styleFrom(padding: const EdgeInsets.all(16)), child: const Text('Connect'))),
              const SizedBox(height: 14),
              const Text('You sign in with your studio owner password on the next screen.', style: TextStyle(color: Colors.white54, fontSize: 13)),
            ]),
          ),
        ),
      );
}

class Feed extends StatefulWidget {
  final String server;
  final VoidCallback onChangeServer;
  const Feed({super.key, required this.server, required this.onChangeServer});
  @override
  State<Feed> createState() => _FeedState();
}

class _FeedState extends State<Feed> {
  late final WebViewController web;
  bool loading = true;
  String? error;

  @override
  void initState() {
    super.initState();
    final origin = Uri.parse(widget.server);
    web = WebViewController()
      ..setJavaScriptMode(JavaScriptMode.unrestricted)
      ..setBackgroundColor(Colors.black)
      ..setNavigationDelegate(NavigationDelegate(
        onPageStarted: (_) => setState(() { loading = true; error = null; }),
        onPageFinished: (_) => setState(() => loading = false),
        onWebResourceError: (e) { if (e.isForMainFrame ?? true) setState(() { loading = false; error = e.description; }); },
        // stay on the studio; never follow links to other sites inside the app
        onNavigationRequest: (r) => Uri.parse(r.url).host == origin.host ? NavigationDecision.navigate : NavigationDecision.prevent,
      ))
      ..loadRequest(Uri.parse('${widget.server}/m'));
    final p = web.platform;
    if (p is AndroidWebViewController) p.setMediaPlaybackRequiresUserGesture(false);
  }

  Future<void> menu() async {
    final pick = await showModalBottomSheet<String>(context: context, backgroundColor: const Color(0xFF16181F), builder: (c) => SafeArea(
      child: Column(mainAxisSize: MainAxisSize.min, children: [
        ListTile(leading: const Icon(Icons.refresh), title: const Text('Reload'), onTap: () => Navigator.pop(c, 'reload')),
        ListTile(leading: const Icon(Icons.dns_outlined), title: const Text('Change studio address'), subtitle: Text(widget.server), onTap: () => Navigator.pop(c, 'server')),
      ]),
    ));
    if (pick == 'reload') web.reload();
    if (pick == 'server') widget.onChangeServer();
  }

  @override
  Widget build(BuildContext context) => PopScope(
        canPop: false,
        onPopInvokedWithResult: (didPop, _) async { if (!didPop && await web.canGoBack()) web.goBack(); },
        child: Scaffold(
          body: SafeArea(
            child: Stack(children: [
              WebViewWidget(controller: web),
              if (loading) const Center(child: CircularProgressIndicator()),
              if (error != null) Container(color: Colors.black, padding: const EdgeInsets.all(28), child: Center(
                child: Column(mainAxisSize: MainAxisSize.min, children: [
                  const Icon(Icons.cloud_off, size: 48, color: Colors.white54),
                  const SizedBox(height: 12),
                  const Text("Can't reach the studio", style: TextStyle(fontSize: 20, fontWeight: FontWeight.w700)),
                  const SizedBox(height: 6),
                  Text('Is the computer on and the studio running?\n${widget.server}', textAlign: TextAlign.center, style: const TextStyle(color: Colors.white60)),
                  const SizedBox(height: 18),
                  FilledButton(onPressed: () => web.reload(), child: const Text('Try again')),
                  TextButton(onPressed: widget.onChangeServer, child: const Text('Change address')),
                ]),
              )),
              // small menu button, bottom-left above the feed's caption
              Positioned(left: 6, top: 6, child: IconButton(onPressed: menu, icon: const Icon(Icons.more_vert, color: Colors.white70))),
            ]),
          ),
        ),
      );
}
