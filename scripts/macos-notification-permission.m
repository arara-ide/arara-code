#import <Foundation/Foundation.h>
#import <UserNotifications/UserNotifications.h>

int main(int argc, const char *argv[]) {
	@autoreleasepool {
		UNUserNotificationCenter *center = UNUserNotificationCenter.currentNotificationCenter;
		[center getNotificationSettingsWithCompletionHandler:^(UNNotificationSettings *settings) {
			if (settings.authorizationStatus == UNAuthorizationStatusNotDetermined) {
				if (argc == 2 && strcmp(argv[1], "request") == 0) {
					[center requestAuthorizationWithOptions:UNAuthorizationOptionAlert | UNAuthorizationOptionSound completionHandler:^(BOOL granted, NSError *error) {
						puts(granted ? "allowed" : error ? "unknown" : "blocked");
						exit(0);
					}];
					return;
				}
				puts("undecided");
			} else if (settings.authorizationStatus == UNAuthorizationStatusDenied) {
				puts("blocked");
			} else {
				puts("allowed");
			}
			exit(0);
		}];
		dispatch_main();
	}
}
