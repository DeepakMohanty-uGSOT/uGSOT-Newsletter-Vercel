import { Switch, Route, Router as WouterRouter } from "wouter";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import NotFound from "@/pages/not-found";

import Home from "./pages/Home";
import Login from "./pages/Login";
import Dashboard from "./pages/Dashboard";
import Settings from "./pages/Settings";
import Employees from "./pages/Employees";
import EmployeeDetail from "./pages/EmployeeDetail";
import Newsletters from "./pages/Newsletters";
import NewsletterDrafts from "./pages/NewsletterDrafts";
import NewsletterDetail from "./pages/NewsletterDetail";
import EmailLogs from "./pages/EmailLogs";
import ChangePassword from "./pages/ChangePassword";
import Users from "./pages/Users";
import Themes from "./pages/Themes";
import AuditLog from "./pages/AuditLog";

const queryClient = new QueryClient();

function Router() {
  return (
    <Switch>
      <Route path="/" component={Home} />
      <Route path="/login" component={Login} />
      <Route path="/change-password" component={ChangePassword} />
      <Route path="/users" component={Users} />
      <Route path="/dashboard" component={Dashboard} />
      <Route path="/employees" component={Employees} />
      <Route path="/employees/:id" component={EmployeeDetail} />
      <Route path="/newsletters" component={Newsletters} />
      <Route path="/newsletters/drafts" component={NewsletterDrafts} />
      <Route path="/newsletters/:id" component={NewsletterDetail} />
      <Route path="/themes" component={Themes} />
      <Route path="/audit-log" component={AuditLog} />
      <Route path="/email-logs" component={EmailLogs} />
      <Route path="/settings" component={Settings} />
      <Route component={NotFound} />
    </Switch>
  );
}

function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <WouterRouter base={import.meta.env.BASE_URL.replace(/\/$/, "")}>
          <Router />
        </WouterRouter>
        <Toaster />
      </TooltipProvider>
    </QueryClientProvider>
  );
}

export default App;